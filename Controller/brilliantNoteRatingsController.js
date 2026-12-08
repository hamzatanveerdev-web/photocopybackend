const { poolPromise, sql } = require("../db");

const checkBrilliantNoteRating = async (req, res) => {
  const noteId = Number(req.query.NoteId);
  const studentId = String(req.query.StudentId || "").trim();

  if (
    !Number.isSafeInteger(noteId) ||
    noteId < 1 ||
    !studentId ||
    studentId.length > 14 ||
    req.query.TeacherId
  ) {
    return res.status(400).json({
      success: false,
      message: "A valid note ID and student ID are required; teachers cannot rate notes",
    });
  }

  try {
    const pool = await poolPromise;
    const noteResult = await pool.request()
      .input("NoteId", sql.Int, noteId)
      .input("StudentId", sql.VarChar(14), studentId)
      .query(`
        SELECT TOP (1)
          note_id,
          CASE WHEN StudentId = @StudentId THEN 1 ELSE 0 END AS IsOwner
        FROM brilliantStudentNotes
        WHERE note_id = @NoteId
          AND Status = 'Approved'
      `);
    const note = noteResult.recordset[0];

    if (!note) {
      return res.status(404).json({
        success: false,
        message: "Brilliant note not found or unavailable",
      });
    }
    if (note.IsOwner) {
      return res.status(403).json({
        success: false,
        message: "This is your own note; you cannot rate it",
      });
    }
    
    const result = await pool.request()
      .input("NoteId", sql.Int, noteId)
      .input("StudentId", sql.VarChar(14), studentId)
      .query(`
        SELECT CASE WHEN EXISTS (
          SELECT 1
          FROM BrilliantNoteRatings
          WHERE NoteId = @NoteId AND StudentId = @StudentId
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
  const noteId = Number(req.body?.NoteId);
  const studentId = String(req.body?.StudentId || "").trim();

  if (
    !Number.isSafeInteger(noteId) ||
    noteId < 1 ||
    !studentId ||
    studentId.length > 14 ||
    req.body?.TeacherId
  ) {
    return res.status(400).json({
      success: false,
      message: "A valid note ID and student ID are required; teachers cannot rate notes",
    });
  }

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
      .input("StudentId", sql.VarChar(14), studentId)
      .query("SELECT TOP (1) Reg_No FROM STMTR WHERE Reg_No = @StudentId");

    if (!identityResult.recordset.length) {
      return res.status(404).json({
        success: false,
        message: "Student not found",
      });
    }

    const noteResult = await pool.request()
      .input("NoteId", sql.Int, noteId)
      .input("StudentId", sql.VarChar(14), studentId)
      .query(`
        SELECT TOP (1)
          note_id,
          CASE WHEN StudentId = @StudentId THEN 1 ELSE 0 END AS IsOwner
        FROM brilliantStudentNotes
        WHERE note_id = @NoteId
          AND Status = 'Approved'
      `);
    const note = noteResult.recordset[0];

    if (!note) {
      return res.status(404).json({
        success: false,
        message: "Brilliant note not found or unavailable",
      });
    }
    if (note.IsOwner) {
      return res.status(403).json({
        success: false,
        message: "This is your own note; you cannot rate it",
      });
    }

    await pool.request()
      .input("NoteId", sql.Int, noteId)
      .input("StudentId", sql.VarChar(14), studentId)
      .input("Stars", sql.Int, stars)
      .query(`
        INSERT INTO BrilliantNoteRatings (NoteId, StudentId, Stars)
        VALUES (@NoteId, @StudentId, @Stars)
      `);

    const ratingResult = await pool.request()
      .input("NoteId", sql.Int, noteId)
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
