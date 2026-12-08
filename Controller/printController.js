const { poolPromise, sql } = require("../db");
const multer = require("multer");
const fs = require("fs");
const {
  countSelectedPages,
  ensureTeacherQuotaOrderTable,
  reserveTeacherQuotaPages,
} = require("../utils/teacherQuota");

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
  } = req.body;
if(!StudentId || !TeacherId || !CourseNo || !PhotocopierId || !StartDate || !StartWeek || !EndWeek || !WeekInterval || !DayOfWeek || !Copies || !PaperType || !ColorMode || !PrintSides
){
  return res.status(400).json({
    success: false,
    message: "Missing required fields",
  });

}
  const numericValues = [
    ["PhotocopierId", PhotocopierId, 1],
    ["StartWeek", StartWeek, 1],
    ["EndWeek", EndWeek, 1],
    ["WeekInterval", WeekInterval, 1],
    ["DayOfWeek", DayOfWeek, 1],
    ["Copies", Copies, 1],
  ];

  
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
  Sunday: 7
};

const dayOfWeek = dayMap[DayOfWeek]; 

  if (Number(EndWeek) < Number(StartWeek)) {
    return res.status(400).json({
      success: false,
      message: "EndWeek must be greater than or equal to StartWeek",
    });
  }

  try {
    const pool = await poolPromise;
    const result = await pool.request()
      .input("StudentId", sql.VarChar(14), StudentId.trim())
      .input("TeacherId", sql.VarChar(10), TeacherId.trim())
      .input("CourseNo", sql.VarChar(10), CourseNo.trim())
      .input("PhotocopierId", sql.Int, Number(PhotocopierId))
      .input("StartDate", sql.Date, StartDate)
      .input("StartWeek", sql.Int, Number(StartWeek))
      .input("EndWeek", sql.Int, Number(EndWeek))
      .input("WeekInterval", sql.Int, Number(WeekInterval))
      .input("DayOfWeek", sql.Int, Number(dayOfWeek))
      .input("Copies", sql.Int, Number(Copies))
      .input("PaperType", sql.VarChar(20), PaperType.trim())
      .input("ColorMode", sql.VarChar(20), ColorMode.trim())
      .input("PrintSides", sql.VarChar(20), PrintSides.trim())
      .query(`
        INSERT INTO PrintSchedules
        (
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
          Status,
          CreatedAt
        )
        OUTPUT INSERTED.ScheduleId, INSERTED.Status, INSERTED.CreatedAt
        VALUES
        (
          @StudentId,
          @TeacherId,
          @CourseNo,
          @PhotocopierId,
          @StartDate,
          @StartWeek,
          @EndWeek,
          @WeekInterval,
          @DayOfWeek,
          @Copies,
          @PaperType,
          @ColorMode,
          @PrintSides,
          'Active',
          GETDATE()
        )
      `);

    return res.status(201).json({
      success: true,
      message: "Weekly print schedule created successfully",
      data: result.recordset[0],
    });
  } catch (err) {
    console.error("Create weekly print schedule error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to create weekly print schedule",
      error: err.message,
    });
  }
};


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
    const result = await pool
      .request()
      .query(`
        SELECT * FROM PrintSchedules
        WHERE StudentId ='${req_no}'
      `);

    return res.status(200).json({
      success: true,
      message: "Print schedules fetched successfully",
      data: result.recordset,
    });

  } catch (err) {
    console.error("Get print schedule by request number error:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to get print schedule by request number",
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
    pickup_time,
    order_type,
  } = req.body;


  console.log("Received request body:", req.body);

  if (!Array.isArray(notes) || notes.length === 0 || !pickup_time || !order_type) {
    return res.status(400).json({ success: false, message: "Missing required fields" });
  }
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

  // har note ki settings validate karo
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

    // 1) har note teacher ka hai ya student ka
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

    // 2) EK order
    const orderResult = await new sql.Request(transaction)
      .input("user_id", sql.VarChar, user_id)
      .input("user_type", sql.VarChar, user_type)
      .input("order_type", sql.VarChar, order_type)
      .input("photocopier_id", sql.VarChar, photocopier_id ? String(photocopier_id) : null)
      .query(`
        INSERT INTO ORDERS (user_id, user_type, order_type, photocopier_id)
        VALUES (@user_id, @user_type, @order_type, @photocopier_id);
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

    // 3) har note ki apni settings ke saath apni row
    for (const n of resolved) {
      await new sql.Request(transaction)
        .input("order_id", sql.Int, order_id)
        .input("teacher_note_id", sql.Int, n.teacher_note_id)
        .input("student_note_id", sql.Int, n.student_note_id)
        .input("color_mode", sql.VarChar, n.color_mode)
        .input("print_sides", sql.VarChar, n.print_sides)
        .input("copies", sql.Int, Number(n.copies))
        .input("pickup_time", sql.VarChar, pickup_time)
        .input("paperweight", sql.VarChar, String(n.paperweight))
        .input("page_ranges", sql.VarChar, n.page_ranges)
        .query(`
          INSERT INTO Note_Print_detail
          (order_id, teacher_note_id, student_note_id, color_mode, print_sides, copies, pickup_time, PaperWeight , page_ranges)
          VALUES
          (@order_id, @teacher_note_id, @student_note_id, @color_mode, @print_sides, @copies, @pickup_time, @paperweight, @page_ranges)
        `);
    }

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
    copies,
    no_of_pages,
    color_mode,
    print_sides,
    pickup_time,
    paperweight,
    page_ranges,
  } = req.body;
 
console.log("Received request body:", req.body);
  if (!title || !order_type || !Reg_no || !copies || !no_of_pages || !color_mode || !print_sides || !pickup_time || !paperweight || !page_ranges) {
  return res.status(400).json({
    success: false,
    message: "Missing required fields",
  });
}
   if (!req.file || !req.file.filename) {
  return res.status(400).json({
    success: false,
    message: "PDF file is required",
  });
}
try {
    let user_type = 'student';
const no_of_pages_num = parseInt(no_of_pages, 10);
const copies_num = parseInt(copies, 10);
    const filePath = `/uploads/${req.file.filename}`;
    const pool = await poolPromise;
    const result = await pool.request().query(` 
      INSERT INTO PersonalNotes (user_id, title, no_of_pages, file_path)

      VALUES ('${Reg_no}', '${title}',  ${no_of_pages_num}, '${filePath}')
        SELECT SCOPE_IDENTITY() AS personal_note_id;
    `);
    const personalNoteId = result.recordset[0].personal_note_id;

    const order = await pool.request().query(`
      insert into ORDERS  (user_id, user_type, order_type)
      values ('${Reg_no}', '${user_type}', '${order_type}');

        SELECT SCOPE_IDENTITY() AS order_id
      `);
   const order_id = order.recordset[0].order_id;
    await pool.request().query(`
      INSERT INTO Note_Print_detail (order_id, personal_note_id, copies, color_mode, print_sides, pickup_time , paperweight, page_ranges)

      values ('${order_id}', '${personalNoteId}', '${copies_num}', '${color_mode}', '${print_sides}', '${pickup_time}', '${paperweight}', '${page_ranges}')
`);

    return res.json({
      success: true,
      message: "Note print request created successfully",
      order_id,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

module.exports = {
  autoweeklyprint,
  NotesPrintRequest,
  CreateNotePrintRequest,
  personalnoteprintorder,
  getprintschedulebyreqno,
  files,
};
