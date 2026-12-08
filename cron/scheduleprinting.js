const cron = require("node-cron");
const { sql, poolPromise } = require("../db");
const notifyPhotocopierOfPrintOrder = require("../utils/printOrderNotifications");

const TIME_ZONE = "Asia/Karachi";

/* ------------------------------------------------------------------ */
/*  Date helpers                                                       */
/* ------------------------------------------------------------------ */

const DAY_MAP = {
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6,
  Sunday: 7,
};

// DayOfWeek is INT in the table (1 = Monday ... 7 = Sunday)
function getDayNumber(day) {
  if (typeof day === "number") return day;
  if (day === null || day === undefined) return null;

  const text = String(day).trim();
  if (/^\d+$/.test(text)) return Number(text);

  return DAY_MAP[text] || null;
}

// "YYYY-MM-DD" in Pakistan time
function getPakistanDate() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function dateToUTC(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

// Monday = 1 ... Sunday = 7
function getWeekDayNumber(date) {
  const day = date.getUTCDay();
  return day === 0 ? 7 : day;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

// First date on/after StartDate that falls on the schedule's weekday
function getFirstRunDate(startDateString, selectedDay) {
  const date = dateToUTC(startDateString);
  const targetDay = getDayNumber(selectedDay);

  if (!targetDay || targetDay < 1 || targetDay > 7) {
    throw new Error(`Invalid DayOfWeek: ${selectedDay}`);
  }

  const diff = (targetDay - getWeekDayNumber(date) + 7) % 7;
  date.setUTCDate(date.getUTCDate() + diff);
  return date;
}

/**
 * Decide what a schedule should do today.
 *
 * Returns:
 *   { action: "skip" }      -> nothing to do today
 *   { action: "expire" }    -> schedule is finished, mark Expired
 *   { action: "run", week } -> create an order, `week` = semester week number
 *
 * Meaning of the columns:
 *   StartWeek    : semester week number on the first run date
 *   EndWeek      : last semester week that may print
 *   WeekInterval : print every N weeks (1 = every week, 2 = every 2nd week)
 */
function evaluateSchedule(schedule, todayString) {
  const today = dateToUTC(todayString);

  const firstRun = getFirstRunDate(schedule.StartDate, schedule.DayOfWeek);

  const startWeek = Number(schedule.StartWeek) || 1;
  const endWeek = Number(schedule.EndWeek) || 16;
  const interval = Math.max(Number(schedule.WeekInterval) || 1, 1);

  // Date of the last possible run (the week that reaches EndWeek)
  const weeksToEnd = Math.max(endWeek - startWeek, 0);
  const lastRun = new Date(firstRun.getTime() + weeksToEnd * 7 * MS_PER_DAY);

  // Finished: expire it even if today isn't the schedule day
  if (today > lastRun) return { action: "expire" };

  // Not started yet
  if (today < firstRun) return { action: "skip" };

  // Not the schedule weekday
  if (getWeekDayNumber(today) !== getDayNumber(schedule.DayOfWeek)) {
    return { action: "skip" };
  }

  const weeksPassed = Math.round((today - firstRun) / (7 * MS_PER_DAY));

  // Respect WeekInterval (every 2nd week, etc.)
  if (weeksPassed % interval !== 0) return { action: "skip" };

  return { action: "run", week: startWeek + weeksPassed };
}

/* ------------------------------------------------------------------ */
/*  Note lookup                                                        */
/* ------------------------------------------------------------------ */

async function getScheduleNotes(transaction, schedule, weekNo) {
  const teacher = await new sql.Request(transaction)
    .input("CourseNo", sql.VarChar(10), schedule.CourseNo)
    .input("Discipline", sql.NVarChar(50), String(schedule.Discipline))
    .input("WeekNo", sql.Int, weekNo)
    .input("ScheduleId", sql.Int, schedule.ScheduleId)
    .query(`
      SELECT DISTINCT n.note_id
      FROM Notes n
      INNER JOIN dbo.PrintScheduleSources src
        ON src.TeacherId = n.Emps_no
      WHERE src.ScheduleId = @ScheduleId
        AND n.Course_no = @CourseNo
        AND CAST(n.DISCIPLINE AS NVARCHAR(50)) = @Discipline
        AND n.week_no = @WeekNo
    `);

  const student = await new sql.Request(transaction)
    .input("CourseNo", sql.VarChar(10), schedule.CourseNo)
    .input("Discipline", sql.NVarChar(50), String(schedule.Discipline))
    .input("WeekNo", sql.Int, weekNo)
    .input("ScheduleId", sql.Int, schedule.ScheduleId)
    .query(`
      SELECT DISTINCT n.note_id
      FROM brilliantStudentNotes n
      INNER JOIN dbo.PrintScheduleSources src
        ON src.BrilliantStudentId = n.StudentId
      WHERE src.ScheduleId = @ScheduleId
        AND n.Course_no = @CourseNo
        AND CAST(n.Discipline AS NVARCHAR(50)) = @Discipline
        AND n.week_no = @WeekNo
        AND n.Status = 'Approved'
    `);

  return [
    ...teacher.recordset.map((r) => ({ type: "teacher", noteId: r.note_id })),
    ...student.recordset.map((r) => ({ type: "student", noteId: r.note_id })),
  ];
}

/* ------------------------------------------------------------------ */
/*  Create order                                                       */
/* ------------------------------------------------------------------ */

async function insertNoteDetail(transaction, orderId, schedule, pickupTime, note) {
  await new sql.Request(transaction)
    .input("order_id", sql.Int, orderId)
    .input("color_mode", sql.VarChar(20), schedule.ColorMode)
    .input("print_sides", sql.VarChar(20), schedule.PrintSides)
    .input("copies", sql.Int, Number(schedule.Copies) || 1)
    .input("pickup_time", sql.VarChar(19), pickupTime)
    .input("Pages_range", sql.VarChar(50), schedule.Pages_range || "all pages")
    .input("Paperweight", sql.Decimal(10, 2), schedule.Paperweight)
    .input("personal_note_id", sql.Int, null)
    .input("teacher_note_id", sql.Int, note.type === "teacher" ? note.noteId : null)
    .input("student_note_id", sql.Int, note.type === "student" ? note.noteId : null)
   
    .query(`
      INSERT INTO Note_Print_detail
        (order_id, color_mode, print_sides, copies, pickup_time,
         personal_note_id, teacher_note_id, student_note_id,Paperweight, page_ranges)
      VALUES
        (@order_id, @color_mode, @print_sides, @copies,
         CONVERT(DATETIME2(0), @pickup_time, 126),
         @personal_note_id, @teacher_note_id, @student_note_id, @Paperweight , @Pages_range)
    `);
}

async function createPrintOrder(schedule, scheduledFor, weekNo) {
  const pool = await poolPromise;
  const transaction = new sql.Transaction(pool);

  try {
    await transaction.begin();

    // 1) Already created for this schedule + date?
    const existing = await new sql.Request(transaction)
      .input("ScheduleId", sql.Int, schedule.ScheduleId)
      .input("ScheduledFor", sql.VarChar(10), scheduledFor)
      .query(`
        SELECT TOP 1 order_id
        FROM Orders WITH (UPDLOCK, HOLDLOCK)
        WHERE ScheduleId = @ScheduleId
          AND ScheduledFor = CAST(@ScheduledFor AS DATE)
      `);

    if (existing.recordset.length > 0) {
      await transaction.rollback();
      return { created: false, reason: "already_exists" };
    }
    
    // 2) Find notes FIRST - never create an empty order
    const notes = await getScheduleNotes(transaction, schedule, weekNo);
    
    if (notes.length === 0) {
      await transaction.rollback();
      console.warn(
        `⚠️ No notes found | Schedule ${schedule.ScheduleId} | Course ${schedule.CourseNo} | ${scheduledFor}`
      );

      return { created: false, reason: "no_notes" };
    }

    // 3) pickup_time ("HH:mm") + scheduled date -> "YYYY-MM-DDTHH:mm:00"
    const pickupTime = schedule.PickupTime
      ? `${scheduledFor}T${schedule.PickupTime}:00`
      : null;

    

    // 4) Orders row (status Pending = shows up in the photocopier's queue)
    const orderResult = await new sql.Request(transaction)
      .input("user_id", sql.VarChar(20), schedule.StudentId)
      .input("user_type", sql.VarChar(20), "Student")
      .input("order_type", sql.VarChar(20), "Scheduled")
      .input("status", sql.VarChar(20), "Pending")
      .input("photocopier_id", sql.Int, schedule.PhotocopierId)
      .input("ScheduleId", sql.Int, schedule.ScheduleId)
      .input("ScheduledFor", sql.VarChar(10), scheduledFor)
      .input("pickup_time", sql.VarChar(19), pickupTime)
      
      .query(`
        INSERT INTO Orders
          (user_id, user_type, order_type, status, created_at,
           photocopier_id, ScheduleId, ScheduledFor, pickup_time )
        OUTPUT INSERTED.order_id
        VALUES
          (@user_id, @user_type, @order_type, @status, GETDATE(),
           @photocopier_id, @ScheduleId, CAST(@ScheduledFor AS DATE),
           CONVERT(DATETIME2(0), @pickup_time, 126) )
      `);

    const orderId = orderResult.recordset[0].order_id;

    // 5) Note_Print_detail rows
    for (const note of notes) {
      await insertNoteDetail(transaction, orderId, schedule, pickupTime, note);
    }

    await notifyPhotocopierOfPrintOrder(transaction, {
      photocopierId: schedule.PhotocopierId,
      orderId,
      requesterId: schedule.StudentId,
      requesterRole: "student",
      orderType: "Scheduled",
    });

    await transaction.commit();

    console.log(
      `✅ Order ${orderId} | Student ${schedule.StudentId} | Course ${schedule.CourseNo} | ` +
        `Photocopier ${schedule.PhotocopierId} | Notes ${notes.length} | ${scheduledFor}`
    );

    return { created: true, orderId, photocopierId: schedule.PhotocopierId };
  } catch (error) {
    try {
      await transaction.rollback();
    } catch (_) {
      /* transaction already finished */
    }

    // Unique index hit = another run already created it (safe to ignore)
    if (error.number === 2601 || error.number === 2627) {
      return { created: false, reason: "already_exists" };
    }

    throw error;
  }
}

/* ------------------------------------------------------------------ */
/*  Main job                                                           */
/* ------------------------------------------------------------------ */

let isRunning = false;

/**
 * @param {string} [dateOverride] "YYYY-MM-DD" - handy for testing/demo
 */
async function processAutoPrintSchedules(dateOverride) {
  if (isRunning) {
    console.log("⏭️ Previous auto print run still in progress, skipping");
    return;
  }
  isRunning = true;

  const today = dateOverride || getPakistanDate();
  console.log(`\n⏰ Auto print started | Pakistan date: ${today}`);

  const summary = { created: 0, existing: 0, noNotes: 0, expired: 0, failed: 0 };

  try {
    const pool = await poolPromise;

    // Note: the column is pickup_time in the table; formatted as HH:mm here.
    // Dates are converted in SQL so we never parse JS Date objects.
    const result = await pool.request().query(`
      SELECT
        s.ScheduleId,
        s.StudentId,
        s.CourseNo,
        s.Discipline,
        s.PhotocopierId,
        CONVERT(VARCHAR(10), s.StartDate, 23) AS StartDate,
        s.StartWeek,
        s.EndWeek,
        s.WeekInterval,
        s.DayOfWeek,
        s.Copies,
        s.Paperweight,
        s.ColorMode,
        s.PrintSides,
        s.Pages_range,
        CONVERT(VARCHAR(5), s.pickup_time, 108) AS PickupTime,
        s.Status
      FROM dbo.PrintSchedules s
      WHERE s.Status = 'Active'
        AND EXISTS (
          SELECT 1
          FROM dbo.PrintScheduleSources src
          WHERE src.ScheduleId = s.ScheduleId
        )
    `);

    console.log(`📋 Active schedules with sources: ${result.recordset.length}`);

    for (const schedule of result.recordset) {
      try {
        const decision = evaluateSchedule(schedule, today);

        if (decision.action === "skip") continue;

        if (decision.action === "expire") {
          await pool
            .request()
            .input("ScheduleId", sql.Int, schedule.ScheduleId)
            .query(`
              UPDATE dbo.PrintSchedules
              SET Status = 'Expired'
              WHERE ScheduleId = @ScheduleId AND Status = 'Active'
            `);
          summary.expired++;
          console.log(`🏁 Schedule expired: ${schedule.ScheduleId}`);
          continue;
        }

        const outcome = await createPrintOrder(schedule, today, decision.week);

        if (outcome.created) {
          summary.created++;
        } else if (outcome.reason === "no_notes") summary.noNotes++;
        else summary.existing++;
      } catch (err) {
        summary.failed++;
        console.error(`❌ Schedule ${schedule.ScheduleId} failed:`, err.message);
      }
    }

    console.log(`✅ Auto print finished | ${JSON.stringify(summary)}\n`);
  } catch (error) {
    console.error("❌ Auto print cron failed:", error);
  } finally {
    isRunning = false;
  }
}

/* ------------------------------------------------------------------ */
/*  Scheduling                                                         */
/* ------------------------------------------------------------------ */

// Once a day at 00:05 Pakistan time (was every minute)
cron.schedule("5 0 * * *", () => processAutoPrintSchedules(), {
  timezone: TIME_ZONE,
});

// Catch-up on server start: if the server was off at 00:05, today's orders
// are still created. Safe to repeat because of the duplicate checks.
processAutoPrintSchedules();


console.log("✅ Auto Print Cron Job started...");

module.exports = {
  processAutoPrintSchedules,
  evaluateSchedule, // exported so you can test the date logic
};

/*
Run once in SQL Server so duplicates are impossible even if two runs overlap:

CREATE UNIQUE INDEX UX_Orders_Schedule_Date
ON Orders (ScheduleId, ScheduledFor)
WHERE ScheduleId IS NOT NULL;
*/