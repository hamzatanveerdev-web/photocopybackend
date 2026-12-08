const { poolPromise, sql } = require("../db");

const getRatingRequest = (res, source) => {
  const noteId = Number(source.NoteId);
  const studentId = String(source.StudentId || "").trim();
  const teacherId = String(source.TeacherId || "").trim();
  const isStudent = Boolean(studentId) && !teacherId;
  const isTeacher = Boolean(teacherId) && !studentId;

  if (!Number.isSafeInteger(noteId) || noteId < 1 || (!isStudent && !isTeacher)) {
    res.status(400).json({
      success: false,
      message: "A valid note ID and exactly one student or teacher ID are required",
    });
    return null;
  }

  const userId = isStudent ? studentId : teacherId;
  if (userId.length > 14) {
    res.status(400).json({
      success: false,
      message: "The user ID must be 14 characters or fewer",
    });
    return null;
  }

  return {
    noteId,
    userId,
    isStudent,
    raterColumn: isStudent ? "StudentId" : "TeacherId",
    identityTable: isStudent ? "STMTR" : "EMPMTR",
    identityColumn: isStudent ? "Reg_No" : "Emp_no",
  };
};

const getApprovedOrTeacherNote = async (pool, input) => {
  const result = await pool.request()
    .input("NoteId", sql.Int, input.noteId)
    .input("TeacherId", sql.VarChar(14), input.userId)
    .query(`
      SELECT TOP (1) note_id, Status, TeacherId
      FROM brilliantStudentNotes
      WHERE note_id = @NoteId
        AND ${input.isStudent ? "Status = 'Approved'" : "TeacherId = @TeacherId"}
    `);
  return result.recordset[0];
};

const checkBrilliantNoteRating = async (req, res) => {
  const input = getRatingRequest(res, req.query);
  if (!input) return;

  try {
    const pool = await poolPromise;
    const note = await getApprovedOrTeacherNote(pool, input);
    if (!note || (input.isStudent && note.Status !== "Approved") ||
      (!input.isStudent && String(note.TeacherId).trim() !== input.userId)) {
      return res.status(404).json({
        success: false,
        message: "Brilliant note not found or unavailable",
      });
    }

    const result = await pool.request()
      .input("NoteId", sql.Int, input.noteId)
      .input("UserId", sql.VarChar(14), input.userId)
      .query(`
        SELECT CASE WHEN EXISTS (
          SELECT 1
          FROM BrilliantNoteRatings
          WHERE NoteId = @NoteId AND ${input.raterColumn} = @UserId
        ) THEN CAST(1 AS BIT) ELSE CAST(0 AS BIT) END AS hasRated
      `);

    return res.json({
      success: true,
      hasRated: result.recordset[0].hasRated,
    });
  } catch (error) {
    console.error("Failed to check Brilliant Note rating:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to check note rating",
    });
  }
};

const rateBrilliantNote = async (req, res) => {
  const input = getRatingRequest(res, req.body);
  if (!input) return;

  const stars = Number(req.body.Stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    return res.status(400).json({
      success: false,
      message: "Rating must be between 1 and 5 stars",
    });
  }

  try {
    const pool = await poolPromise;
    const identityResult = await pool.request()
      .input("UserId", sql.VarChar(14), input.userId)
      .query(`SELECT TOP (1) ${input.identityColumn} FROM ${input.identityTable} WHERE ${input.identityColumn} = @UserId`);

    if (!identityResult.recordset.length) {
      return res.status(404).json({
        success: false,
        message: input.isStudent ? "Student not found" : "Teacher not found",
      });
    }

    const note = await getApprovedOrTeacherNote(pool, input);
    if (!note || (input.isStudent && note.Status !== "Approved") ||
      (!input.isStudent && String(note.TeacherId).trim() !== input.userId)) {
      return res.status(404).json({
        success: false,
        message: "Brilliant note not found or unavailable",
      });
    }

    await pool.request()
      .input("NoteId", sql.Int, input.noteId)
      .input("UserId", sql.VarChar(14), input.userId)
      .input("Stars", sql.Int, stars)
      .query(`
        INSERT INTO BrilliantNoteRatings (NoteId, ${input.raterColumn}, Stars)
        VALUES (@NoteId, @UserId, @Stars)
      `);

    const ratingResult = await pool.request()
      .input("NoteId", sql.Int, input.noteId)
      .query(`
        SELECT
          COUNT(*) AS ratingCount,
          AVG(CAST(Stars AS DECIMAL(4, 2))) AS averageRating
        FROM BrilliantNoteRatings
        WHERE NoteId = @NoteId
      `);

    return res.status(201).json({
      success: true,
      message: "Note rating saved",
      ratingCount: ratingResult.recordset[0].ratingCount,
      averageRating: ratingResult.recordset[0].averageRating,
    });
  } catch (error) {
    const errorNumber = error.number || error.originalError?.info?.number;
    if (errorNumber === 2601 || errorNumber === 2627) {
      return res.status(409).json({
        success: false,
        message: "You have already rated this note",
      });
    }

    console.error("Failed to save Brilliant Note rating:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to save note rating",
    });
  }
};

module.exports = { checkBrilliantNoteRating, rateBrilliantNote };
