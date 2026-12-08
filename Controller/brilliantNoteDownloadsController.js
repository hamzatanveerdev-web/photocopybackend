const { poolPromise, sql } = require("../db");

const recordBrilliantNoteDownload = async (req, res) => {
  const noteId = Number(req.body?.NoteId);
  const studentId = String(req.body?.StudentId || "").trim();
  const teacherId = String(req.body?.TeacherId || "").trim();
  const isStudent = Boolean(studentId) && !teacherId;
  const isTeacher = Boolean(teacherId) && !studentId;
  const userId = isStudent ? studentId : teacherId;

  if (!Number.isSafeInteger(noteId) || noteId < 1 || (!isStudent && !isTeacher) || userId.length > 14) {
    return res.status(400).json({
      success: false,
      message: "A valid note ID and exactly one downloader ID are required",
    });
  }

  let transaction;
  let transactionStarted = false;

  try {
    const pool = await poolPromise;
    const identityResult = await pool.request()
      .input("UserId", sql.VarChar(14), userId)
      .query(isStudent
        ? "SELECT TOP (1) Reg_No FROM STMTR WHERE Reg_No = @UserId"
        : "SELECT TOP (1) Emp_no FROM EMPMTR WHERE Emp_no = @UserId");

    if (!identityResult.recordset.length) {
      return res.status(404).json({
        success: false,
        message: isStudent ? "Downloading student not found" : "Downloading teacher not found",
      });
    }
   
    const noteResult = await pool.request()
      .input("NoteId", sql.Int, noteId)
      .query(`
        SELECT TOP (1) Status, TeacherId ,StudentId
        FROM brilliantStudentNotes
        WHERE note_id = @NoteId
      `);
 const regno=noteResult.recordset[0].StudentId;

    if (!noteResult.recordset.length) {
      return res.status(404).json({
        success: false,
        message: "Brilliant note not found",
      });
    }

    const note = noteResult.recordset[0];
    if (isStudent && note.Status !== "Approved") {
      return res.status(403).json({
        success: false,
        message: "This brilliant note is not available for download",
      });
    }
    if (isTeacher && String(note.TeacherId).trim() !== teacherId) {
      return res.status(403).json({
        success: false,
        message: "You cannot download this note",
      });
    }

    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    transactionStarted = true;

    const downloaderColumn = isStudent ? "StudentId" : "TeacherId";
    const existingDownload = await new sql.Request(transaction)
      .input("NoteId", sql.Int, noteId)
      .input("UserId", sql.VarChar(14), userId)
      .query(`
        SELECT TOP (1) DownloadId
        FROM BrilliantNoteDownloads WITH (UPDLOCK, HOLDLOCK)
        WHERE NoteId = @NoteId AND ${downloaderColumn} = @UserId
      `);
 

      if(studentId===regno){
      
        console.log("User is the owner of the note, no download record added.");
      } else {
       
      
    if (!existingDownload.recordset.length) {
      await new sql.Request(transaction)
        .input("NoteId", sql.Int, noteId)
        .input("UserId", sql.VarChar(14), userId)
        .query(`
          INSERT INTO BrilliantNoteDownloads (NoteId, ${downloaderColumn})
          VALUES (@NoteId, @UserId)
        `);
    }
  }

    const countResult = await new sql.Request(transaction)
      .input("NoteId", sql.Int, noteId)
      .query(`
        SELECT COUNT(*) AS downloadCount
        FROM BrilliantNoteDownloads
        WHERE NoteId = @NoteId
      `);

    await transaction.commit();
    transactionStarted = false;

    return res.status(200).json({
      success: true,
      recorded: !existingDownload.recordset.length,
      downloaderId: userId,
      downloadCount: countResult.recordset[0].downloadCount,
    });
  } catch (error) {
    if (transactionStarted) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Failed to roll back Brilliant Notes download transaction:", rollbackError);
      }
    }
    console.error("Failed to record Brilliant Notes download:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to record Brilliant Notes download",
    });
  }
};

module.exports = { recordBrilliantNoteDownload };
