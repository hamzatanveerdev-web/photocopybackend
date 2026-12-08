const { poolPromise, sql } = require("../db");
const multer = require("multer");
const fs = require("fs");
const { getPageCount } = require("../utils/pageCount");

//teacher enroll course show
const teacherenrollcourse = async (req, res) => {
  const user_id = req.query.user_id;
  console.log(user_id);
  try { 
  const pool = await poolPromise;

const result = await pool
  .request()
  .input("user_id", sql.NVarChar, user_id)
  .query(`
    SELECT
        e.Emp_no,
        e.Emp_firstname + ' ' + e.Emp_lastname AS fullname,
        a.COURSE_NO,
        MIN(c.Course_desc) AS Course_desc,
        MAX(a.SEMESTER_NO) AS SEMESTER_NO
    FROM EMPMTR e
    JOIN ALLOCATE a ON e.Emp_no = a.EMP_NO
    JOIN CRSMTR c ON c.course_no = a.COURSE_NO
    WHERE e.Emp_no = @user_id
    AND a.semester_no = (
        SELECT MAX(semester_no)
        FROM ALLOCATE
        WHERE EMP_NO = @user_id
    )
    GROUP BY
        e.Emp_no,
        e.Emp_firstname,
        e.Emp_lastname,
        a.COURSE_NO
  `);
    return res.status(200).json({
      success: true,
      message: "Enrolled Courses fetched successfully",
      data: result.recordset,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

// view course notes
const courseNotes = async (req, res) => {
  const { Course_no } = req.params;
  console.log(Course_no);
  try {
    const pool = await poolPromise;
    const result = await pool
      .request()
      .input("Course_no", sql.NVarChar, Course_no)
      .query(
        `select note_id ,title ,Course_no,week_no,no_of_pages, file_url,created_at  from Notes where Course_no=@Course_no`,
      );

    return res.status(200).json({
      success: true,
      message: "Enrolled Courses fetched successfully",
      data: result.recordset,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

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

const uploadCourseNotes = async (req, res) => {
  const { title, Emp_no, Course_no, week_no, notify_students,DISCIPLINE,SOS } =
    req.body;

  if (!title || !Emp_no || !Course_no || !week_no ) {
    return res.status(400).json({
      success: false,
      message: "Missing required fields",
    });
  }

  if (!req.file.filename) {
    return res.status(400).json({
      success: false,
      message: "PDF file is required",
    });
  }

  try {
    const pool = await poolPromise;

    const pageCount = await getPageCount(req.file.path);
    console.log(pageCount);


    console.log("totalpage in file have "+pageCount);   

    let status = "";
    if (Emp_no) {
      status = "approved";
    } else {
      status = "pending";
    }

    const filePath = `/uploads/${req.file.filename}`;

    await pool
      .request()
      .input("title", sql.NVarChar, title)
      .input("Emp_no", sql.NVarChar, Emp_no)
      .input("Course_no", sql.NVarChar, Course_no)
      .input("week_no", sql.Int, week_no)
      .input("no_of_pages", sql.Int, pageCount)
      .input("status", sql.NVarChar, status)
      .input("SOS", sql.NVarChar, SOS)
      .input("DISCIPLINE", sql.NVarChar, DISCIPLINE)
      .input("filePath", sql.NVarChar, filePath).query(`
        INSERT INTO Notes (title, Emps_no, Course_no, week_no, no_of_pages, status, SOS, DISCIPLINE, file_url)
        VALUES (@title, @Emp_no, @Course_no, @week_no, @no_of_pages, @status, @SOS, @DISCIPLINE, @filePath)
      `);

    if (notify_students) {
      const studentsResult = await pool
        .request()
        .input("Emp_no", sql.NVarChar, Emp_no)
        .input("Course_no", sql.NVarChar, Course_no).query(`
       SELECT distinct c.REG_NO FROM Crsdtl c JOIN ALLOCATE a   ON a.COURSE_NO = c.Course_no 
         AND a.SEMESTER_NO = c.SEMESTER_NO WHERE   a.EMP_NO = @Emp_no   AND a.COURSE_NO = @Course_no 
         AND a.SEMESTER_NO = (SELECT MAX(SEMESTER_NO) FROM ALLOCATE WHERE EMP_NO = @Emp_no AND COURSE_NO = @Course_no)
   `);
      const teachername = await pool
        .request()
        .input("Emp_no", sql.NVarChar, Emp_no).query(`
          select Emp_firstname+' '+Emp_lastname as TeacherName from EMPMTR where Emp_no=@Emp_no 
         `);

      let message = `New notes uploaded for Course ${title} ${Course_no} by your teacher ${teachername.recordset[0].TeacherName}.`;
      const students = studentsResult.recordset;
      for (const student of students) {
        await pool
          .request()
          .input("sender_id", sql.NVarChar, Emp_no)
          .input("sender_role", sql.NVarChar, "teacher")
          .input("receiver_id", sql.NVarChar, student.REG_NO)
          .input("receiver_role", sql.NVarChar, "student")
          .input("notification_type", sql.NVarChar, "COURSE_NOTE_UPLOADED")
          .input("title", sql.NVarChar, "New Course Note")
          .input("message", sql.NVarChar, message)
          .input("reference_id", sql.Int, null)
          .input("reference_type", sql.NVarChar, "COURSE_NOTE")
          .input("is_read", sql.Bit, 0).query(`
            INSERT INTO Notifications (
              receiver_id, receiver_role, sender_id, sender_role,
              notification_type, title, message, reference_id, reference_type, is_read
            )
            VALUES (
              @receiver_id, @receiver_role, @sender_id, @sender_role,
              @notification_type, @title, @message, @reference_id, @reference_type, @is_read
            );
          `);
      }
    }
    return res.status(200).json({
      success: true,
      message: "Notes uploaded successfully",
    });
  } catch (err) {
    console.error("Error uploading notes:", err);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

const selectspacificcoursediscipline=async(req,res)=>{
  const {Course_no,Emp_no}=req.query;
  if (!Course_no || !Emp_no) {
    return res.status(400).json({
      success: false,
      message: "Missing required fields",
    });
  }
  try {
    const pool = await poolPromise;
    const result = await pool
      .request()
      .input("Course_no", sql.NVarChar, Course_no)
      .input("Emp_no", sql.NVarChar, Emp_no).query(`
        SELECT SOS, DISCIPLINE FROM ALLOCATE a
        WHERE Course_no= @Course_no and Emp_no= @Emp_no   AND a.SEMESTER_NO = (SELECT MAX(SEMESTER_NO) FROM ALLOCATE WHERE EMP_NO = @Emp_no AND COURSE_NO = @Course_no)
      `);

    if (result.recordset.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Course not found or not assigned to this teacher",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Course discipline fetched successfully",
      data: result.recordset,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }

}

const viewenrollcoursestudent = async (req, res) => {
  const Emp_no = req.query.emp_no;
  const course_no = req.query.course_no;

  if (!Emp_no || !course_no) {
    return res.status(400).json({
      success: false,
      message: "Missing required fields",
    });
  }
  try {
    const pool = await poolPromise;
    const result = await pool
      .request()
      .input("Emp_no", sql.NVarChar, Emp_no)
      .input("course_no", sql.NVarChar, course_no).query(`

SELECT distinct
 s.St_firstname + ' ' + s.St_lastname AS StudentFullName,
    c.Course_no,
    c.SECTION,
    c.SEMESTER_NO,
    c.DISCIPLINE,
	ag.CGPA,
	a.SemC,
    c.REG_NO,

    case when BrilliantId is not null then 1 else 0 end as isBrilliant
FROM ALLOCATE a
INNER JOIN Crsdtl c 
    ON a.COURSE_NO = c.Course_no
    AND a.SEMESTER_NO = c.SEMESTER_NO
    AND a.SECTION = c.SECTION
    AND a.DISCIPLINE = c.DISCIPLINE
    AND a.SOS = c.SOS
	INNER JOIN Accgpa ag on ag.REG_NO=c.REG_NO 
	AND ag.SemC = (SELECT MAX(SemC) FROM Accgpa where REG_NO = c.REG_NO and CGPA>3.2)
 

  left JOIN BrilliantStudents bs
    ON bs.StudentId = c.REG_NO
    AND bs.TeacherId = @Emp_no
    AND bs.CourseId = c.Course_no

  INNER JOIN STMTR s 
    ON s.Reg_No = c.REG_NO
WHERE a.EMP_NO = @Emp_no
  AND a.COURSE_NO = @course_no
   AND a.SEMESTER_NO = (
    SELECT TOP 1 SEMESTER_NO
    FROM ALLOCATE
    WHERE EMP_NO = @Emp_no
      AND COURSE_NO = @course_no
    ORDER BY SEMESTER_NO DESC
)

  order by c.DISCIPLINE ,c.SECTION

`);

    return res.status(200).json({
      success: true,
      message: "Enrolled Courses fetched successfully",
      data: result.recordset,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

const markbrilliant = async (req, res) => {
  const { reg_no, stdname, course_no, semester_no, emp_no, emp_name } =
    req.body;
  console.log(course_no);
  if (
    !course_no || !reg_no || !stdname || !semester_no || !emp_no || !emp_name) {    return res.status(400).json({
      success: false,
      message: "Missing required fields",
    });
  }
  try {
    const pool = await poolPromise;
    const result = await pool
      .request()
      .input("course_no", sql.NVarChar, course_no)
      .input("reg_no", sql.NVarChar, reg_no)
      .input("stdname", sql.NVarChar, stdname)
      .input("semester_no", sql.Int, semester_no)
      .input("emp_no", sql.NVarChar, emp_no)
      .input("emp_name", sql.NVarChar, emp_name).query(`
            INSERT INTO BrilliantStudents (CourseId, StudentId, StudentName, TeacherName, Semester_No, TeacherId)
            VALUES (@course_no, @reg_no, @stdname, @emp_name, @semester_no, @emp_no)
        `);
    const message = `Mr. ${emp_name} allow to Upload personal notes to help your classmates for course ${course_no} `;
    await pool
      .request()
      .input("emp_no", sql.NVarChar, emp_no)
      .input("reg_no", sql.NVarChar, reg_no)
      .input("message", sql.NVarChar, message)
      .input("notification_type", sql.NVarChar, "BRILLIANT_STUDENT_MARKED")
      .input("title", sql.NVarChar, "Marked as Brilliant")
      .query(`
        INSERT INTO Notifications (
          receiver_id, receiver_role, sender_id, sender_role,
          notification_type, title, message, reference_id, reference_type, is_read
        )
        VALUES (
          @reg_no, 'student', @emp_no, 'teacher',
          @notification_type, @title, @message, NULL, 'BRILLIANT_STUDENT', 0
        );
      `);
    return res.status(200).json({
      success: true,
      message: "Brilliant marked successfully",
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

const getBrilliantStudentNotesRequest = async (req, res) => {
  const emp_no = req.query.emp_no;

  if (!emp_no) {
    return res.status(400).json({
      success: false,
      message: "Employee number required",
    });
  }

  try {
    const pool = await poolPromise;
    const result = await pool.request().input("emp_no", sql.NVarChar, emp_no)
      .query(`
      SELECT distinct bsn.*, s.St_firstname + ' ' + s.St_lastname AS StudentName, c.Course_desc,
        (SELECT COUNT(*) FROM BrilliantNoteDownloads bnd WHERE bnd.NoteId = bsn.note_id) AS download_count,
        (SELECT COUNT(*) FROM BrilliantNoteRatings bnr WHERE bnr.NoteId = bsn.note_id) AS rating_count,
        (SELECT AVG(CAST(bnr.Stars AS DECIMAL(4, 2))) FROM BrilliantNoteRatings bnr WHERE bnr.NoteId = bsn.note_id) AS average_rating
      FROM brilliantStudentNotes bsn
      LEFT JOIN STMTR s ON s.Reg_No = bsn.StudentId
      LEFT JOIN CRSMTR c ON c.course_no = bsn.Course_no
      WHERE bsn.TeacherId = @emp_no
     and bsn.Status='Pending'
      ORDER BY bsn.CreatedAt DESC
    `);

    return res.json({
      success: true,
      message: "Brilliant student notes requests fetched successfully",
      data: result.recordset,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

//approve student notes
const approveStudentNotes = async (req, res) => {
  const { id } = req.body;
  console.log(id);
  if (!id) {
    return res.status(400).json({
      success: false,
      message: "Note ID required",
    });
  }

  try {
    const pool = await poolPromise;
    const result = await pool.request().input("id", sql.Int, id).query(`
      UPDATE brilliantStudentNotes 
      SET Status = 'Approved'
      WHERE note_id = @id
    `);

    const notifystudent = await pool.request().input("id", sql.Int, id).query(`
     select notify_std ,StudentId ,Course_no ,TeacherId ,title from brilliantStudentNotes where note_id = @id
    `);
    const Emp_no = notifystudent.recordset[0].TeacherId;
    const Course_no = notifystudent.recordset[0].Course_no;
    const StudentId = notifystudent.recordset[0].StudentId;
    const Title = notifystudent.recordset[0].title;
    const teachername=await pool .request().query(`select Emp_firstname+' '+Emp_lastname+' '+Emp_middle as tname from EMPMTR where Emp_no='${Emp_no}'`);
    const teacherName = teachername.recordset[0].tname;
      const coursetitle=await pool .request().query(`select title from course where course_no='${Course_no}'`);
    const coursetit = coursetitle.recordset[0].title;
    
    let msg = `${Title} note for Course ${coursetit} has been approved by Sir ${teacherName}`;

    await pool
      .request()
      .input("receiver_id", sql.NVarChar, StudentId)
      .input("receiver_role", sql.NVarChar, "student")
      .input("sender_id", sql.NVarChar, Emp_no)
      .input("sender_role", sql.NVarChar, "teacher")
      .input("notification_type", sql.NVarChar, "NOTE_APPROVED")
      .input("title", sql.NVarChar, "Note Approved")
      .input("msg", sql.NVarChar, msg)
      .input("reference_id", sql.Int, Number(id))
      .input("reference_type", sql.NVarChar, "NOTE")
      .input("is_read", sql.Bit, 0).query(`
  INSERT INTO Notifications (
    receiver_id, receiver_role, sender_id, sender_role,
    notification_type, title, message, reference_id, reference_type, is_read
  )
  VALUES (
    @receiver_id, @receiver_role, @sender_id, @sender_role,
    @notification_type, @title, @msg, @reference_id, @reference_type, @is_read
  );
`);
    if (
      notifystudent.recordset.length > 0 &&
      Number(notifystudent.recordset[0].notify_std) === 1
    ) {
      const studentsResult = await pool
        .request()
        .input("Emp_no", sql.NVarChar, Emp_no)
        .input("Course_no", sql.NVarChar, Course_no).query(`
       SELECT distinct c.REG_NO FROM Crsdtl c JOIN ALLOCATE a   ON a.COURSE_NO = c.Course_no 
  AND a.SEMESTER_NO = c.SEMESTER_NO WHERE   a.EMP_NO = @Emp_no   AND a.COURSE_NO = @Course_no 
  AND a.SEMESTER_NO = (SELECT MAX(SEMESTER_NO) FROM ALLOCATE WHERE EMP_NO = @Emp_no AND COURSE_NO = @Course_no)
   `);
      let message = `New ${Title} note uploaded for Course  ${Course_no} by  ${StudentId}.`;

      const students = studentsResult.recordset;

      for (const student of students) {
        if (student.REG_NO !== StudentId) {
          await pool
            .request()
            .input("sender_id", sql.NVarChar, Emp_no)
            .input("sender_role", sql.NVarChar, "teacher")
            .input("receiver_id", sql.NVarChar, student.REG_NO)
            .input("receiver_role", sql.NVarChar, "student")
            .input("notification_type", sql.NVarChar, "student_notes")
            .input("title", sql.NVarChar, "New Student Note")
            .input("message", sql.NVarChar, message)
            .input("reference_id", sql.Int, Number(id))
            .input("reference_type", sql.NVarChar, "NOTE")
            .input("is_read", sql.Bit, 0).query(`
            INSERT INTO Notifications (
              receiver_id, receiver_role, sender_id, sender_role,
              notification_type, title, message, reference_id, reference_type, is_read
            )
            VALUES (
              @receiver_id, @receiver_role, @sender_id, @sender_role,
              @notification_type, @title, @message, @reference_id, @reference_type, @is_read
            );
          `);
        }
      }
    }

    return res.status(200).json({
      success: true,
      message: "Student notes approved successfully",
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

//reject notes
const rejectStudentNotes = async (req, res) => {
  const { id } = req.body;

  if (!id) {
    return res.status(400).json({
      success: false,
      message: "Note ID required",
    });
  }

  try {
    const pool = await poolPromise;
    const result = await pool.request().input("id", sql.Int, id).query(`
      UPDATE brilliantStudentNotes 
      SET Status = 'Rejected'
      WHERE note_id = @id
    `);

    return res.status(200).json({
      success: true,
      message: "Student notes rejected successfully",
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};
//remove cencel brilliant student
const removeBrilliantStudent = async (req, res) => {
  const { reg_no } = req.body;

  if (!reg_no) {
    return res.status(400).json({
      success: false,
      message: "Note ID required",
    });
  }

  try {
    const pool = await poolPromise;
    const result = await pool.request().input("reg_no", sql.NVarChar, reg_no)
      .query(`
      DELETE FROM  BrilliantStudents 
      WHERE StudentId = @reg_no
    `);

    return res.status(200).json({
      success: true,
      message: "Student notes removed successfully",
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

//delete teacher course note
const deletenotes = async (req, res) => {
  const id = req.query.id;

  if (!id) { 
    return res.status(400).json({
      success: false,
      message: "Note ID required",
    });
  }

  try {
    const pool = await poolPromise;
    const result = await pool.request().input("id", sql.Int, id).query(`
      DELETE FROM Notes
      WHERE note_id = @id
    `);

    return res.status(200).json({
      success: true,
      message: "Note deleted successfully",
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

const countTeacherNotes = async (req, res) => {
  const emp_no = req.query.user_id;

  if (!emp_no) {
    return res.status(400).json({
      success: false,
      message: "Employee number required",
    });
  }

  try {
    const pool = await poolPromise;
    const result = await pool.request().input("emp_no", sql.NVarChar, emp_no).query(`
      SELECT COUNT(*) as note_count
      FROM Notes
      WHERE Emps_no = @emp_no
    `);

    return res.status(200).json({
      success: true,
      message: "Teacher notes count fetched successfully",
      count: result.recordset[0].note_count,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};
//fetch designation for assign quota 
const designation =async(ewq,res)=>{
  try{
    const pool=await poolPromise;
    const result=await pool.request().query(`
      SELECT DISTINCT Emp_No ,TeacherName+'-'+Designation as Designation
      FROM TeacherDesignation where Emp_No is not null
    `);
    console.log(result);
    return res.status(200).json({
      success: true,
      message: "Designation fetched successfully",
      data: result.recordset,
    });
  }
  catch(err){
    console.error(err);
    res.status(500).json({
      success: false,
      error: err.message,
    });
  }
}

const teacherquotaassignment = async (req, res) => {
  const { emp_no, semesterno, pages } = req.body || {};
  const empNo =
    typeof emp_no === "string" || typeof emp_no === "number"
      ? String(emp_no).trim()
      : "";
  const pageCount = Number(pages);
  const validSemester =
    (typeof semesterno === "string" && semesterno.trim().length > 0) ||
    (typeof semesterno === "number" && Number.isFinite(semesterno));

  if (!emp_no || !validSemester || !Number.isInteger(pageCount) || pageCount < 1) {
    return res.status(400).json({
      success: false,
      message: "A valid Emp_No, semester number, and positive page count are required",
    });
  }

  try {
    const pool = await poolPromise;
    const teacherResult = await pool.request()
      .input("emp_no", sql.NVarChar(100), empNo)
      .query(`
        SELECT TOP (1) Emp_No, Designation
        FROM TeacherDesignation
        WHERE Emp_No = @emp_no
        ORDER BY Designation
      `);

    if (teacherResult.recordset.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Teacher not found",
      });
    }

    const year = new Date().getFullYear();
    const semesterNo = String(semesterno + year);

    const check=await pool.request().query(` select SemesterNo from TeacherQuota where Emp_No = '${empNo}' and SemesterNo = '${semesterNo}' ` )

    if(check.recordset.length>0){
      return res.status(400).json({
        success: false,
        message: "Quota for this teacher and semester already assigned",
      });
    }
    else{
    const teacher = teacherResult.recordset[0];
    await pool.request()
      .input("emp_no", sql.NVarChar(100), empNo)
      .input("designation", sql.NVarChar(100), teacher.Designation)
      .input("semester_no", sql.NVarChar(100), semesterNo)

      .input("total_pages", sql.Int, pageCount)
      .query(`
        INSERT INTO TeacherQuota (Emp_No, Designation, SemesterNo, TotalPages)
        VALUES (@emp_no, @designation, @semester_no, @total_pages)
      `);
      return res.status(200).json({
        success: true,
        message: "Teacher quotas assigned successfully",
        teachersUpdated: 1,
        pagesPerTeacher: pageCount,
      });
    }

  } catch (err) {
    console.error(err);

    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};


const fetchassignquotadesignations = async (req, res) => {
  try {
    const pool = await poolPromise;

    const result = await pool.request().query(`
      SELECT DISTINCT
          tq.Emp_No,
          e.Emp_firstname + ' ' + e.Emp_lastname AS EmployeeName,
          tq.Designation,
          tq.TotalPages,
          tq.UsedPages,
          tq.SemesterNo
      FROM TeacherQuota tq
      INNER JOIN EMPMTR e
          ON e.Emp_no = tq.Emp_No
    `);

    return res.status(200).json({
      success: true,
      message: "Designation fetched successfully",
      data: result.recordset,
    });

  } catch (err) {
    console.error(err);

    return res.status(500).json({
      success: false,
      error: err.message,
    });
  }
};

const getTeacherQuota = async (req, res) => {
  const empNo = req.query.emp_no;

  if (!empNo) {
    return res.status(400).json({
      success: false,
      message: "Employee number is required",
    });
  }

  try {
    const pool = await poolPromise;
    const result = await pool
      .request()
      .input("emp_no", sql.NVarChar, empNo)
      .query(`
        SELECT
          Emp_No,
          SemesterNo,
          TotalPages,
          ISNULL(UsedPages, 0) AS UsedPages,
          ISNULL(ReservedPages, 0) AS ReservedPages,
          Designation
        FROM TeacherQuota
        WHERE Emp_No = @emp_no
      `);

    return res.status(200).json({
      success: true,
      data: result.recordset,
    });
  } catch (err) {
    console.error("Failed to fetch teacher quota:", err);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch teacher quota",
    });
  }
};


module.exports = {
  teacherenrollcourse,
  courseNotes,
  files,
  uploadCourseNotes,
  selectspacificcoursediscipline,
  viewenrollcoursestudent,
  markbrilliant,
  getBrilliantStudentNotesRequest,
  approveStudentNotes,
  rejectStudentNotes,
  removeBrilliantStudent,
  deletenotes,
  countTeacherNotes,
  teacherquotaassignment,
  designation,
  fetchassignquotadesignations,
  getTeacherQuota
};
