const cron = require("node-cron");
const { sql,poolPromise } = require("../db");



const TIME_ZONE = "Asia/Karachi";       
  

const DAY_MAP = {
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6,
  Sunday: 7,
};

function getDayNumber(day) {
                                                               
  if (typeof day === "number") {
    return day;
  }

  if (!day) {
    return null;
  }

  return DAY_MAP[String(day).trim()];
}


function getPakistanDate() {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  return formatter.format(new Date());
}

function dateToUTC(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);

  return new Date(
    Date.UTC(
      year,
      month - 1,
      day
    )
  );
}

function getWeekDayNumber(date) {
  const day = date.getUTCDay();

  return day === 0 ? 7 : day;
}


function getFirstRunDate(startDateString, selectedDay) {
  const date = dateToUTC(startDateString);

  const startDay = getWeekDayNumber(date);
  const targetDay = getDayNumber(selectedDay);

  if (!targetDay) {
    throw new Error(`Invalid DayOfWeek: ${selectedDay}`);
  }

  let difference = targetDay - startDay;

  if (difference < 0) {
    difference += 7;
  }

  date.setUTCDate(date.getUTCDate() + difference);

  return date;
}


function getScheduleWeek(schedule, todayString) {
  const startDateString = String(schedule.StartDate).slice(0, 10);

  const today = dateToUTC(todayString);

  const firstRunDate = getFirstRunDate(
    startDateString,
    schedule.DayOfWeek
  );

  
  if (today < firstRunDate) {
    return null;
  }

  const millisecondsPerWeek = 7 * 24 * 60 * 60 * 1000;

  const differenceWeeks = Math.floor(
    (today.getTime() - firstRunDate.getTime()) /
      millisecondsPerWeek
  );

  const startWeek = Number(schedule.StartWeek) || 1;
  const interval = Number(schedule.WeekInterval) || 1;

  const currentWeek =
    startWeek + differenceWeeks * interval;

  return currentWeek;
}


function isTodayScheduleDay(schedule, todayString) {
  const today = dateToUTC(todayString);

  const todayNumber = getWeekDayNumber(today);
  const scheduleDayNumber = getDayNumber(schedule.DayOfWeek);

  return todayNumber === scheduleDayNumber;
}



async function createPrintOrder(schedule, scheduledFor) {
  const pool = await poolPromise;

  const transaction = new sql.Transaction(pool);

  try {
    await transaction.begin();

   
    const existingOrder = await new sql.Request(transaction)
      .input("scheduleId", sql.Int, schedule.ScheduleId)
      .input("scheduledFor", sql.Date, scheduledFor)
      .query(`
        SELECT TOP 1 order_id
        FROM Orders
        WHERE ScheduleId = @scheduleId
          AND ScheduledFor = @scheduledFor
      `);

    if (existingOrder.recordset.length > 0) {
      console.log(
        `⚠️ Order already exists | Schedule ${schedule.ScheduleId} | ${scheduledFor}`
      );

      await transaction.rollback();
      return {
        created: false,
        reason: "already_exists",
      };
    }

  
    const orderResult = await new sql.Request(transaction)
      .input("user_id", sql.VarChar(20), schedule.StudentId)
      .input("user_type", sql.VarChar(20), "Student")
      .input("order_type", sql.VarChar(20), "Scheduled")
      .input("status", sql.VarChar(20), "Pending")
      .input("photocopier_id", sql.Int, schedule.PhotocopierId)
      .input("scheduleId", sql.Int, schedule.ScheduleId)
      .input("scheduledFor", sql.Date, scheduledFor)
      .query(`
        INSERT INTO Orders
        (
          user_id,
          user_type,
          order_type,
          status,
          created_at,
          photocopier_id,
          ScheduleId,
          ScheduledFor
        )
        OUTPUT INSERTED.order_id
        VALUES
        (
          @user_id,
          @user_type,
          @order_type,
          @status,
          GETDATE(),
          @photocopier_id,
          @ScheduleId,
          @ScheduledFor
        )
      `);

    const orderId = orderResult.recordset[0].order_id;

   

    let teacherNotes = [];
    let studentNotes = [];

   
    const teacherNotesResult = await new sql.Request(transaction)
      .input("CourseNo", sql.VarChar(10), schedule.CourseNo)
      .input("TeacherId", sql.VarChar(10), schedule.TeacherId)
      .query(`
        SELECT note_id
        FROM Notes
        WHERE Course_no = @CourseNo
          AND Emps_no = @TeacherId
      `);

    teacherNotes = teacherNotesResult.recordset;

    const studentNotesResult = await new sql.Request(transaction)
      .input("CourseNo", sql.VarChar(10), schedule.CourseNo)
      .input("StudentId", sql.VarChar(14), schedule.StudentId)
      .query(`
        SELECT note_id
        FROM brilliantStudentNotes
        WHERE Course_no = @CourseNo
          AND StudentId = @StudentId
          AND Status = 'Approved'
      `);

    studentNotes = studentNotesResult.recordset;

   
    for (const note of teacherNotes) {
      await new sql.Request(transaction)
        .input(
          "order_id",
          sql.Int,
          orderId
        )
        .input(
          "color_mode",
          sql.VarChar(20),
          schedule.ColorMode
        )
        .input(
          "print_sides",
          sql.VarChar(20),
          schedule.PrintSides
        )
        .input(
          "copies",
          sql.Int,
          Number(schedule.Copies) || 1
        )
        .input(
          "pickup_time",
          sql.VarChar(30),
          null
        )
        .input(
          "personal_note_id",
          sql.Int,
          null
        )
        .input(
          "teacher_note_id",
          sql.Int,
          note.note_id
        )
        .input(
          "student_note_id",
          sql.Int,
          null
        )
        .query(`
          INSERT INTO Note_Print_detail
          (
            order_id,
            color_mode,
            print_sides,
            copies,
            pickup_time,
            personal_note_id,
            teacher_note_id,
            student_note_id
          )
          VALUES
          (
            @order_id,
            @color_mode,
            @print_sides,
            @copies,
            @pickup_time,
            @personal_note_id,
            @teacher_note_id,
            @student_note_id
          )
        `);
    }

   
    for (const note of studentNotes) {
      await new sql.Request(transaction)
        .input(
          "order_id",
          sql.Int,
          orderId
        )
        .input(
          "color_mode",
          sql.VarChar(20),
          schedule.ColorMode
        )
        .input(
          "print_sides",
          sql.VarChar(20),
          schedule.PrintSides
        )
        .input(
          "copies",
          sql.Int,
          Number(schedule.Copies) || 1
        )
        .input(
          "pickup_time",
          sql.VarChar(30),
          null
        )
        .input(
          "personal_note_id",
          sql.Int,
          null
        )
        .input(
          "teacher_note_id",
          sql.Int,
          null
        )
        .input(
          "student_note_id",
          sql.Int,
          note.note_id
        )
        .query(`
          INSERT INTO Note_Print_detail
          (
            order_id,
            color_mode,
            print_sides,
            copies,
            pickup_time,
            personal_note_id,
            teacher_note_id,
            student_note_id
          )
          VALUES
          (
            @order_id,
            @color_mode,
            @print_sides,
            @copies,
            @pickup_time,
            @personal_note_id,
            @teacher_note_id,
            @student_note_id
          )
        `);
    }

    await transaction.commit();

    console.log(
      `✅ Scheduled order created | ` +
      `Order: ${orderId} | ` +
      `Student: ${schedule.StudentId} | ` +
      `Course: ${schedule.CourseNo} | ` +
      `Schedule: ${schedule.ScheduleId} | ` +
      `Date: ${scheduledFor}`
    );

    return {
      created: true,
      orderId,
    };

  } catch (error) {
    try {
      await transaction.rollback();
    } catch (rollbackError) {
      console.error("Rollback error:", rollbackError);
    }

    console.error(
      `❌ Failed schedule ${schedule.ScheduleId}:`,
      error.message
    );

    throw error;
  }
}


async function processAutoPrintSchedules() {
  console.log(
    `\n⏰ Auto print cron started: ${new Date().toISOString()}`
  );

  const today = getPakistanDate();

  console.log(`📅 Pakistan date: ${today}`);

  try {
   

    
const pool = await poolPromise;

    const result = await pool.request().query(`
      SELECT
        ScheduleId,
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

      FROM PrintSchedules
      WHERE Status = 'Active'
    `);

    const schedules = result.recordset;

    console.log(
      `📋 Active schedules found: ${schedules.length}`
    );

    for (const schedule of schedules) {
      try {
       
        if (
          !isTodayScheduleDay(
            schedule,
            today
          )
        ) {
          continue;
        }

     
        const currentWeek =
          getScheduleWeek(
            schedule,
            today
          );

      
        if (currentWeek === null) {
          continue;
        }

        const startWeek =
          Number(schedule.StartWeek) || 1;

        const endWeek =
          Number(schedule.EndWeek) || 16;

     
        if (currentWeek > endWeek) {
          await pool.request()
            .input(
              "ScheduleId",
              sql.Int,
              schedule.ScheduleId
            )
            .query(`
              UPDATE PrintSchedules
              SET Status = 'Expired'
              WHERE ScheduleId = @ScheduleId
            `);

          console.log(
            `🏁 Schedule expired: ${schedule.ScheduleId}`
          );

          continue;
        }

      
        if (currentWeek < startWeek) {
          continue;
        }

        await createPrintOrder(
          schedule,
          today
        );

      } catch (scheduleError) {
        console.error(
          `❌ Schedule ${schedule.ScheduleId} failed:`,
          scheduleError.message
        );
      }
    }

    console.log(
      `✅ Auto print cron finished: ${today}\n`
    );

  } catch (error) {
    console.error(
      "❌ Auto print cron failed:",
      error
    );
  }
}



cron.schedule(
  "* * * * *",
  async () => {
    await processAutoPrintSchedules();
  },
  {
    timezone: TIME_ZONE,
  }
);

console.log(
  "✅ Auto Print Cron Job started..."
);

module.exports = {
  processAutoPrintSchedules,
};