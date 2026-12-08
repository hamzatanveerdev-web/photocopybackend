const { poolPromise, sql } = require("../db");
const multer = require("multer");
const fs = require("fs");
const {
  countSelectedPages,
  ensureTeacherQuotaOrderTable,
  reserveTeacherQuotaPages,
} = require("../utils/teacherQuota");
const notifyPhotocopierOfPrintOrder = require("../utils/printOrderNotifications");

const filesstorage = multer.diskStorage({
  destination: function (req, file, cb) {
    if (!fs.existsSync("uploads")) {
      fs.mkdirSync("uploads");
    }
    cb(null, "uploads/");
  },
  filename: function (req, file, cb) {
    cb(null, Date.now() + "-" + file.originalname);
  },
});

const files = multer({ storage: filesstorage });

const autoweeklyprint = async (req, res) => {
  const {
    StudentId,
    TeacherId,
    CourseNo,
    PhotocopierId,
    StartDate,
    StartWeek,
    EndWeek,
    WeekInterval,
    DayOfWeek,
    Copies,
    PaperType,
    ColorMode,
    PrintSides,
    pickup_time,
    sources,
  } = req.body || {};
  const missingRequiredField =
    !StudentId ||
    !TeacherId ||
    !CourseNo ||
    PhotocopierId === undefined ||
    PhotocopierId === null ||
    !StartDate ||
    StartWeek === undefined ||
    StartWeek === null ||
    EndWeek === undefined ||
    EndWeek === null ||
    WeekInterval === undefined ||
    WeekInterval === null ||
    !DayOfWeek ||
    Copies === undefined ||
    Copies === null ||
    !PaperType ||
    !ColorMode ||
    !PrintSides ||
    !pickup_time ||
    !sources ||
    typeof sources !== "object" ||
    Array.isArray(sources);

  if (missingRequiredField) {
    return res.status(400).json({
      success: false,
      message: "Missing required fields",
    });
  }

  const numericFields = [
    ["PhotocopierId", PhotocopierId],
    ["StartWeek", StartWeek],
    ["EndWeek", EndWeek],
    ["WeekInterval", WeekInterval],
    ["Copies", Copies],
  ];
  if (
    numericFields.some(
      ([, value]) => !Number.isInteger(Number(value)) || Number(value) < 1
    )
  ) {
    return res.status(400).json({
      success: false,
      message: "PhotocopierId, StartWeek, EndWeek, WeekInterval, and Copies must be positive integers",
    });
  }

  if (
    typeof StudentId !== "string" ||
    !StudentId.trim() ||
    StudentId.trim().length > 14 ||
    typeof TeacherId !== "string" ||
    !TeacherId.trim() ||
    typeof CourseNo !== "string" ||
    !CourseNo.trim() ||
    CourseNo.trim().length > 10 ||
    typeof PaperType !== "string" ||
    !PaperType.trim() ||
    typeof ColorMode !== "string" ||
    !ColorMode.trim() ||
    typeof PrintSides !== "string" ||
    !PrintSides.trim() ||
    typeof pickup_time !== "string" ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(pickup_time)
  ) {
    return res.status(400).json({
      success: false,
      message: "Invalid identifier, print setting, or pickup_time; pickup_time must use HH:mm format",
    });
  }

  const startDate = new Date(`${StartDate}T00:00:00.000Z`);
  if (
    typeof StartDate !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(StartDate) ||
    Number.isNaN(startDate.getTime()) ||
    startDate.toISOString().slice(0, 10) !== StartDate
  ) {
    return res.status(400).json({
      success: false,
      message: "StartDate must be a valid date in YYYY-MM-DD format",
    });
  }

  const dayMap = {
    Monday: 1,
    Tuesday: 2,
    Wednesday: 3,
    Thursday: 4,
    Friday: 5,
    Saturday: 6,
    Sunday: 7,
  };
  const dayOfWeek = dayMap[DayOfWeek];
  const brilliantStudentIds = sources.brilliantStudentIds || [];
  const sourceTeacherId = sources.teacherId;

  if (
    typeof DayOfWeek !== "string" ||
    !Object.prototype.hasOwnProperty.call(dayMap, DayOfWeek) ||
    (sourceTeacherId !== undefined &&
      sourceTeacherId !== null &&
      (typeof sourceTeacherId !== "string" ||
        !sourceTeacherId.trim() ||
        sourceTeacherId.trim().length > 10)) ||
    !Array.isArray(brilliantStudentIds) ||
    brilliantStudentIds.some(
      (id) =>
        typeof id !== "string" ||
        !id.trim() ||
        id.trim().length > 14
    ) ||
    (!sourceTeacherId && brilliantStudentIds.length === 0)
  ) {
    return res.status(400).json({
      success: false,
      message: "sources must include a valid teacherId and/or brilliantStudentIds",
    });
  }

  const normalizedBrilliantStudentIds = brilliantStudentIds.map((id) =>
    id.trim()
  );
  if (new Set(normalizedBrilliantStudentIds).size !== normalizedBrilliantStudentIds.length) {
    return res.status(400).json({
      success: false,
      message: "sources.brilliantStudentIds must not contain duplicates",
    });
  }

  if (Number(EndWeek) < Number(StartWeek)) {
    return res.status(400).json({
      success: false,
      message: "EndWeek must be greater than or equal to StartWeek",
    });
  }

  try {
    const pool = await poolPromise;

    // Check if the StudentId already exists in the database
    const finddid=await pool.request().input("StudentId", sql.VarChar(14), StudentId.trim()).query(`
      select Final_course from STMTR where Reg_No=@StudentId
    `);
    const resdis=finddid.recordset[0]?.Final_course;
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
        const page_ranges="all pages"
      const result = await new sql.Request(transaction)
        .input("StudentId", sql.VarChar(14), StudentId.trim())
        .input("CourseNo", sql.VarChar(10), CourseNo.trim())
        .input("PhotocopierId", sql.Int, Number(PhotocopierId))
        .input("StartDate", sql.Date, StartDate)
        .input("StartWeek", sql.Int, Number(StartWeek))
        .input("EndWeek", sql.Int, Number(EndWeek))
        .input("WeekInterval", sql.Int, Number(WeekInterval))
        .input("DayOfWeek", sql.Int, Number(dayOfWeek))
        .input("Copies", sql.Int, Number(Copies))
        .input("Paperweight", sql.VarChar(20), PaperType.trim())
        .input("ColorMode", sql.VarChar(20), ColorMode.trim())
        .input("PrintSides", sql.VarChar(20), PrintSides.trim())
        .input("PickupTime", sql.VarChar(5), pickup_time)
        .input("Pages_range", sql.VarChar(50), page_ranges)
        .input("Discipline", sql.VarChar(10), resdis)
        .query(`
          INSERT INTO dbo.PrintSchedules
          (
            StudentId,
            CourseNo,
            PhotocopierId,
            StartDate,
            StartWeek,
            EndWeek,
            WeekInterval,
            DayOfWeek,
            Copies,
            Paperweight,
            ColorMode,
            PrintSides,
            Discipline,
            Pages_range,
            Pickup_Time,

            Status 
          )
          OUTPUT INSERTED.ScheduleId, INSERTED.Status, INSERTED.CreatedAt
          VALUES
          (
            @StudentId,
            @CourseNo,
            @PhotocopierId,
            @StartDate,
            @StartWeek,
            @EndWeek,
            @WeekInterval,
            @DayOfWeek,
            @Copies,
            @Paperweight,
            @ColorMode,
            @PrintSides,
            @Discipline,
            @Pages_range,
            @PickupTime,
            'Active'
          )
        `);

      const scheduleId = result.recordset[0].ScheduleId;
      for (const studentId of normalizedBrilliantStudentIds) {
        await new sql.Request(transaction)
          .input("ScheduleId", sql.Int, scheduleId)
          .input("BrilliantStudentId", sql.VarChar(14), studentId)
          .query(`
            INSERT INTO dbo.PrintScheduleSources (ScheduleId, BrilliantStudentId)
            VALUES (@ScheduleId, @BrilliantStudentId)
          `);
      }

      if (sourceTeacherId) {
        await new sql.Request(transaction)
          .input("ScheduleId", sql.Int, scheduleId)
          .input("TeacherId", sql.VarChar(10), sourceTeacherId.trim())
          .query(`
            INSERT INTO dbo.PrintScheduleSources (ScheduleId, TeacherId)
            VALUES (@ScheduleId, @TeacherId)
          `);
      }

      await transaction.commit();
      return res.status(201).json({
        success: true,
        message: "Weekly print schedule created successfully",
        data: {
          ...result.recordset[0],
          sources: {
            teacherId: sourceTeacherId ? sourceTeacherId.trim() : null,
            brilliantStudentIds: normalizedBrilliantStudentIds,
          },
        },
      });
    } catch (err) {
      await transaction.rollback();
      throw err;
    }
  } catch (err) {
    console.error("Create weekly print schedule error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to create weekly print schedule",
      error: err.message,
    });
  }
};

const deleteautoweeklyprint = async (req, res) => {
  const { id } = req.params;
  const scheduleId = Number(id);

  if (!Number.isInteger(scheduleId) || scheduleId < 1) {
    return res.status(400).json({
      success: false,
      message: "A valid schedule id is required",
    });
  }

  let transaction;
  try {
    const pool = await poolPromise;
    transaction = new sql.Transaction(pool);
    await transaction.begin();

    const schedule = await new sql.Request(transaction)
      .input("ScheduleId", sql.Int, scheduleId)
      .query(`
        SELECT ps.ScheduleId
        FROM dbo.PrintSchedules ps
        WHERE ps.ScheduleId = @ScheduleId
      `);

    if (schedule.recordset.length === 0) {
      await transaction.rollback();
      return res.status(404).json({
        success: false,
        message: "Weekly print schedule not found",
      });
    }

    await new sql.Request(transaction)
      .input("ScheduleId", sql.Int, scheduleId)
      .query(`
        DELETE FROM dbo.Note_Print_detail
        WHERE order_id IN (
          SELECT o.order_id
          FROM dbo.ORDERS o
          WHERE o.ScheduleId = @ScheduleId
        )
      `);

    await new sql.Request(transaction)
      .input("ScheduleId", sql.Int, scheduleId)
      .query("DELETE FROM dbo.ORDERS WHERE ScheduleId = @ScheduleId");

    await new sql.Request(transaction)
      .input("ScheduleId", sql.Int, scheduleId)
      .query("DELETE FROM dbo.PrintScheduleSources WHERE ScheduleId = @ScheduleId");

    await new sql.Request(transaction)
      .input("ScheduleId", sql.Int, scheduleId)
      .query("DELETE FROM dbo.PrintSchedules WHERE ScheduleId = @ScheduleId");

    await transaction.commit();
    return res.status(200).json({
      success: true,
      message: "Weekly print schedule deleted successfully",
    });
  } catch (err) {
    if (transaction) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Failed to roll back weekly print schedule deletion:", rollbackError);
      }
    }
    console.error("Delete weekly print schedule error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to delete weekly print schedule",
      error: err.message,
    });
  }
}


getprintschedulebyreqno = async (req, res) => {
  const { req_no } = req.query;

  if (!req_no) {
    return res.status(400).json({
      success: false,
      message: "Request number is required",
    });
  }

  try {
    const pool = await poolPromise;

    const result = await pool.request()
      .input("StudentId", sql.VarChar, req_no)
      .query(`
        SELECT
            ps.ScheduleId,
            ps.StudentId,
            ps.CourseNo,
            ps.PhotocopierId,
            ps.StartDate,
            ps.StartWeek,
            ps.EndWeek,
            ps.WeekInterval,
            ps.DayOfWeek,
            ps.Copies,
            ps.Paperweight,
            ps.ColorMode,
            ps.PrintSides,
            ps.Status,
            ps.CreatedAt,
           
            pss.ScheduleSourceId,
            pss.TeacherId,
            pss.BrilliantStudentId,
            CASE
              WHEN pss.TeacherId IS NOT NULL
              THEN e.Emp_firstname + ' ' + e.Emp_lastname
            END AS TeacherName,
            CASE
              WHEN pss.BrilliantStudentId IS NOT NULL
              THEN s.St_firstname + ' ' + s.St_lastname
            END AS BrilliantStudentName
        FROM PrintSchedules ps
        INNER JOIN PrintScheduleSources pss
            ON ps.ScheduleId = pss.ScheduleId
        LEFT JOIN EMPMTR e
            ON e.Emp_no = pss.TeacherId
        LEFT JOIN STMTR s
            ON s.Reg_No = pss.BrilliantStudentId

        WHERE ps.StudentId = @StudentId
        ORDER BY ps.ScheduleId, pss.ScheduleSourceId
      `);

    return res.status(200).json({
      success: true,
      message: "Print schedules fetched successfully",
      data: result.recordset,
    });

  } catch (err) {
    console.error("Get print schedule error:", err);

    return res.status(500).json({
      success: false,
      message: "Failed to get print schedule",
      error: err.message,
    });
  }
};

const NotesPrintRequest = async (req, res) => {
  const course_no = req.query.course_no;
  const note_id = req.query.note_id;
  try {
    console.log(course_no, note_id);
    const pool = await poolPromise;

    const result = await pool.request()
      .query`select distinct n.note_id, n.title ,c.Course_desc, n.week_no,n.no_of_pages , e.Emp_firstname+''+e.Emp_lastname as fullname from Notes n join EMPMTR e on n.Emps_no=e.Emp_no join CRSMTR c on c.Course_no=n.Course_no where n.Course_no=${course_no} and note_id=${note_id}`;
    if (result.recordset.length > 0) {
      console.log(result.recordset[0]);
      res.json({
        success: true,
        message: "Note details fetched successfully",
        data: result.recordset[0],
      });
    } else {
    const result = await pool.request()
      .query`select distinct n.note_id as note_id, n.title as title ,c.Course_desc, n.week_no,n.no_of_pages , s.st_firstname+''+s.st_lastname as fullname from brilliantStudentNotes n join STMTR s on n.StudentId=s.Reg_no join CRSMTR c on c.Course_no=n.Course_no where n.Course_no=${course_no} and note_id=${note_id}`;
    if (result.recordset.length > 0) {
      console.log(result.recordset[0]);
      res.json({
        success: true,
        message: "Note details fetched successfully",
        data: result.recordset[0],
      });
    } else {
      res.status(404).json({
        success: false,
        message: "Note not found",
      });
    }
    }
  } catch (err) {
    console.error("Database error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
};




const COLOR_MODES = ["Color", "B/W"];
const SIDES = ["Single", "Double"];
const WEIGHTS = ["70", "75", "80", "100", "120"];

const CreateNotePrintRequest = async (req, res) => {
  const {
    student_id,
    emp_no,
    semester_no,
    notes,
    photocopier_id,
    pickup_date,
    pickup_time,
    order_type,
  } = req.body;

  console.log("Received request body:", req.body);

  if (!Array.isArray(notes) || notes.length === 0 || !pickup_date || !pickup_time || !order_type) {
    return res.status(400).json({ success: false, message: "Missing required fields" });
  }

  if (
    typeof pickup_date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(pickup_date) ||
    typeof pickup_time !== "string" ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(pickup_time)
  ) {
    return res.status(400).json({
      success: false,
      message: "pickup_date must be YYYY-MM-DD and pickup_time must be HH:mm",
    });
  }

  const [year, month, day] = pickup_date.split("-").map(Number);
  const dateCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    dateCheck.getUTCFullYear() !== year ||
    dateCheck.getUTCMonth() !== month - 1 ||
    dateCheck.getUTCDate() !== day
  ) {
    return res.status(400).json({
      success: false,
      message: "Invalid pickup_date",
    });
  }

  const combinedPickupTime = `${pickup_date}T${pickup_time}:00`;

  if ((student_id && emp_no) || (!student_id && !emp_no)) {
    return res.status(400).json({ success: false, message: "Send either student_id or emp_no only" });
  }
  if (!photocopier_id) {
    return res.status(400).json({ success: false, message: "photocopier_id is required" });
  }
  if (emp_no && !semester_no) {
    return res.status(400).json({
      success: false,
      message: "semester_no is required for teacher print orders",
    });
  }

 // note ki settings validate 
  for (const n of notes) {
    const copies = Number(n.copies);
    if (
      !n.note_id ||
      !COLOR_MODES.includes(n.color_mode) ||
      !SIDES.includes(n.print_sides) ||
      !WEIGHTS.includes(String(n.paperweight)) ||
      typeof n.page_ranges !== "string" ||
      !Number.isInteger(copies) ||
      copies < 1
    ) {
      return res
        .status(400)
        .json({ success: false, message: `Invalid settings for note ${n.note_id}` });
    }
  }

  const user_type = student_id ? "student" : "teacher";
  const user_id = String(student_id || emp_no);

  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);

  try {
    if (emp_no) await ensureTeacherQuotaOrderTable(pool);
    await transaction.begin();

  
    const resolved = [];
    let quotaPageCount = 0;
    for (const n of notes) {
      const t = await new sql.Request(transaction)
        .input("id", sql.Int, n.note_id)
        .query("SELECT note_id, no_of_pages FROM Notes WHERE note_id = @id");

      if (t.recordset.length) {
        resolved.push({
          ...n,
          teacher_note_id: n.note_id,
          student_note_id: null,
          total_pages: t.recordset[0].no_of_pages,
        });
      } else {
        const s = await new sql.Request(transaction)
          .input("id", sql.Int, n.note_id)
          .query("SELECT note_id, no_of_pages FROM brilliantStudentNotes WHERE note_id = @id");

        if (!s.recordset.length) {
          await transaction.rollback();
          return res.status(400).json({ success: false, message: `Invalid note_id: ${n.note_id}` });
        }
        resolved.push({
          ...n,
          teacher_note_id: null,
          student_note_id: n.note_id,
          total_pages: s.recordset[0].no_of_pages,
        });
      }

      const currentNote = resolved[resolved.length - 1];
      const selectedPages = countSelectedPages(
        currentNote.page_ranges,
        Number(currentNote.total_pages)
      );
      if (selectedPages === null) {
        await transaction.rollback();
        return res.status(400).json({
          success: false,
          message: `Invalid page range for note ${n.note_id}`,
        });
      }
      quotaPageCount += selectedPages * Number(n.copies);
    }

    if (emp_no) {
      const reserved = await reserveTeacherQuotaPages(transaction, {
        empNo: String(emp_no),
        semesterNo: String(semester_no),
        pageCount: quotaPageCount,
      });
      if (!reserved) {
        await transaction.rollback();
        return res.status(400).json({
          success: false,
          message: "Insufficient page quota for this semester",
        });
      }
    }

    // 2)  order
    const orderResult = await new sql.Request(transaction)
      .input("user_id", sql.VarChar, user_id)
      .input("user_type", sql.VarChar, user_type)
      .input("order_type", sql.VarChar, order_type)
      .input("photocopier_id", sql.VarChar, photocopier_id ? String(photocopier_id) : null)
      .input("pickup_time", sql.VarChar(19), combinedPickupTime)
      .query(`
        INSERT INTO ORDERS (user_id, user_type, order_type, photocopier_id, pickup_time)
        VALUES (@user_id, @user_type, @order_type, @photocopier_id, CONVERT(DATETIME2(0), @pickup_time, 126));
        SELECT SCOPE_IDENTITY() AS order_id;
      `);

    const order_id = orderResult.recordset[0].order_id;

    if (emp_no) {
      await new sql.Request(transaction)
        .input("order_id", sql.Int, Number(order_id))
        .input("emp_no", sql.NVarChar(100), String(emp_no))
        .input("semester_no", sql.NVarChar(100), String(semester_no))
        .input("page_count", sql.Int, quotaPageCount)
        .query(`
          INSERT INTO dbo.TeacherQuotaPrintOrder
            (order_id, Emp_No, SemesterNo, PageCount, QuotaStatus)
          VALUES
            (@order_id, @emp_no, @semester_no, @page_count, 'reserved')
        `);
    }

    
    for (const n of resolved) {
      await new sql.Request(transaction)
        .input("order_id", sql.Int, order_id)
        .input("teacher_note_id", sql.Int, n.teacher_note_id)
        .input("student_note_id", sql.Int, n.student_note_id)
        .input("color_mode", sql.VarChar, n.color_mode)
        .input("print_sides", sql.VarChar, n.print_sides)
        .input("copies", sql.Int, Number(n.copies))
        .input("pickup_time", sql.VarChar(19), combinedPickupTime)
        .input("paperweight", sql.VarChar, String(n.paperweight))
        .input("page_ranges", sql.VarChar, n.page_ranges)
        .query(`
          INSERT INTO Note_Print_detail
          (order_id, teacher_note_id, student_note_id, color_mode, print_sides, copies, pickup_time, PaperWeight , page_ranges)
          VALUES
          (@order_id, @teacher_note_id, @student_note_id, @color_mode, @print_sides, @copies, CONVERT(DATETIME2(0), @pickup_time, 126), @paperweight, @page_ranges)
        `);
    }

    await notifyPhotocopierOfPrintOrder(transaction, {
      photocopierId: photocopier_id,
      orderId: order_id,
      requesterId: user_id,
      requesterRole: user_type,
      orderType: order_type,
    });

    await transaction.commit();

    return res.json({
      success: true,
      message: "Note print request created successfully",
      order_id,
      notes_count: resolved.length,
    });
  } catch (err) {
    try {
      await transaction.rollback();
    } catch (rollbackError) {
      console.error("Failed to roll back print order:", rollbackError);
    }
    console.error(err);
    return res.status(500).json({ success: false, error: err.message });
  }
};

module.exports = { CreateNotePrintRequest };
const personalnoteprintorder = async (req,res) => {
  const {
    title,
    order_type,
    Reg_no,
    emp_no,
    semester_no,
    user_type: requestedUserType,
    copies,
    no_of_pages,
    color_mode,
    print_sides,
    photocopier_id,
    pickup_date,
    pickup_time,
    paperweight,
    page_ranges,
  } = req.body;
  const isTeacherOrder =
    String(requestedUserType || "").toLowerCase() === "teacher" || Boolean(emp_no);
  const userType = isTeacherOrder ? "teacher" : "student";
  const userId = isTeacherOrder ? emp_no || Reg_no : Reg_no;
  const copiesNum = Number(copies);
  const noOfPagesNum = Number(no_of_pages);

  if (
    !title ||
    !order_type ||
    !userId ||
    !photocopier_id ||
    !Number.isInteger(copiesNum) ||
    copiesNum < 1 ||
    !Number.isInteger(noOfPagesNum) ||
    noOfPagesNum < 1 ||
    !color_mode ||
    !print_sides ||
    !pickup_date ||
    !pickup_time ||
    !paperweight ||
    !page_ranges
  ) {
  return res.status(400).json({
    success: false,
    message: "Missing required fields",
  });
}
  if (isTeacherOrder && !semester_no) {
    return res.status(400).json({
      success: false,
      message: "semester_no is required for teacher print orders",
    });
  }
  if (
    typeof pickup_date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(pickup_date) ||
    typeof pickup_time !== "string" ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(pickup_time)
  ) {
    return res.status(400).json({
      success: false,
      message: "pickup_date must be YYYY-MM-DD and pickup_time must be HH:mm",
    });
  }
  const [year, month, day] = pickup_date.split("-").map(Number);
  const dateCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    dateCheck.getUTCFullYear() !== year ||
    dateCheck.getUTCMonth() !== month - 1 ||
    dateCheck.getUTCDate() !== day
  ) {
    return res.status(400).json({
      success: false,
      message: "Invalid pickup_date",
    });
  }
  const combinedPickupTime = `${pickup_date}T${pickup_time}:00`;
   if (!req.file || !req.file.filename) {
  return res.status(400).json({
    success: false,
    message: "PDF file is required",
  });
}
let transaction;
try {
    const noOfSelectedPages = isTeacherOrder
      ? countSelectedPages(page_ranges, noOfPagesNum)
      : null;
    if (isTeacherOrder && noOfSelectedPages === null) {
      return res.status(400).json({
        success: false,
        message: "Invalid page range for teacher print order",
      });
    }

    const quotaPageCount = isTeacherOrder
      ? noOfSelectedPages * copiesNum
      : null;
    const filePath = `/uploads/${req.file.filename}`;
    const pool = await poolPromise;
    if (isTeacherOrder) await ensureTeacherQuotaOrderTable(pool);
    transaction = new sql.Transaction(pool);
    await transaction.begin();

    if (isTeacherOrder) {
      const reserved = await reserveTeacherQuotaPages(transaction, {
        empNo: String(userId),
        semesterNo: String(semester_no),
        pageCount: quotaPageCount,
      });
      if (!reserved) {
        await transaction.rollback();
        return res.status(400).json({
          success: false,
          message: "Insufficient page quota for this semester",
        });
      }
    }

    const result = await new sql.Request(transaction)
      .input("user_id", sql.VarChar(50), String(userId))
      .input("title", sql.NVarChar(200), title)
      .input("no_of_pages", sql.Int, noOfPagesNum)
      .input("file_path", sql.VarChar(500), filePath)
      .query(` 
      INSERT INTO PersonalNotes (user_id, title, no_of_pages, file_path)
      VALUES (@user_id, @title, @no_of_pages, @file_path)
        SELECT SCOPE_IDENTITY() AS personal_note_id;
    `);
    const personalNoteId = result.recordset[0].personal_note_id;

    const order = await new sql.Request(transaction)
      .input("user_id", sql.VarChar, String(userId))
      .input("user_type", sql.VarChar, userType)
      .input("order_type", sql.VarChar, order_type)
      .input("photocopier_id", sql.VarChar(50), String(photocopier_id))
      .input("pickup_time", sql.VarChar(19), combinedPickupTime)
      .query(`
      INSERT INTO ORDERS (user_id, user_type, order_type, photocopier_id, pickup_time)
      VALUES (@user_id, @user_type, @order_type, @photocopier_id, CONVERT(DATETIME2(0), @pickup_time, 126));

        SELECT SCOPE_IDENTITY() AS order_id
      `);
   const order_id = order.recordset[0].order_id;

    if (isTeacherOrder) {
      await new sql.Request(transaction)
        .input("order_id", sql.Int, Number(order_id))
        .input("emp_no", sql.NVarChar(100), String(userId))
        .input("semester_no", sql.NVarChar(100), String(semester_no))
        .input("page_count", sql.Int, quotaPageCount)
        .query(`
          INSERT INTO dbo.TeacherQuotaPrintOrder
            (order_id, Emp_No, SemesterNo, PageCount, QuotaStatus)
          VALUES
            (@order_id, @emp_no, @semester_no, @page_count, 'reserved')
        `);
    }

    await new sql.Request(transaction)
      .input("order_id", sql.Int, Number(order_id))
      .input("personal_note_id", sql.Int, Number(personalNoteId))
      .input("copies", sql.Int, copiesNum)
      .input("color_mode", sql.VarChar(20), color_mode)
      .input("print_sides", sql.VarChar(20), print_sides)
      .input("pickup_time", sql.VarChar(19), combinedPickupTime)
      .input("paperweight", sql.VarChar(20), String(paperweight))
      .input("page_ranges", sql.VarChar(100), page_ranges)
      .query(`
        INSERT INTO Note_Print_detail
          (order_id, personal_note_id, copies, color_mode, print_sides, pickup_time, paperweight, page_ranges)
        VALUES
          (@order_id, @personal_note_id, @copies, @color_mode, @print_sides,
           CONVERT(DATETIME2(0), @pickup_time, 126), @paperweight, @page_ranges)
      `);

    await notifyPhotocopierOfPrintOrder(transaction, {
      photocopierId: photocopier_id,
      orderId: order_id,
      requesterId: userId,
      requesterRole: userType,
      orderType: order_type,
    });

    await transaction.commit();

    return res.json({
      success: true,
      message: "Note print request created successfully",
      order_id,
      quota_pages_reserved: isTeacherOrder ? quotaPageCount : undefined,
    });
  } catch (err) {
    if (transaction) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Failed to roll back personal print request:", rollbackError);
      }
    }
    console.error(err);
    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

module.exports = {
  autoweeklyprint,
  deleteautoweeklyprint,
  NotesPrintRequest,
  CreateNotePrintRequest,
  personalnoteprintorder,
  getprintschedulebyreqno,
  files,
};
