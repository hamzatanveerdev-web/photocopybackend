const { sql } = require("../db");

const ensureTeacherQuotaOrderTable = async (pool) => {
  await pool.request().query(`
    IF OBJECT_ID(N'dbo.TeacherQuotaPrintOrder', N'U') IS NULL
    BEGIN
      CREATE TABLE dbo.TeacherQuotaPrintOrder (
        order_id INT NOT NULL PRIMARY KEY,
        Emp_No NVARCHAR(100) NOT NULL,
        SemesterNo NVARCHAR(100) NOT NULL,
        PageCount INT NOT NULL,
        QuotaStatus VARCHAR(20) NOT NULL
      );
    END
  `);
};

const countSelectedPages = (pageRanges, totalPages) => {
  const value = String(pageRanges || "").trim();
  if (!value || !Number.isInteger(totalPages) || totalPages < 1) return null;

  const ranges = value.split(",").map((part) => {
    const match = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) return null;
    const start = Number(match[1]);
    const end = match[2] ? Number(match[2]) : start;
    if (start < 1 || end < start || end > totalPages) return null;
    return { start, end };
  });

  if (ranges.some((range) => range === null)) return null;
  ranges.sort((a, b) => a.start - b.start);
  for (let index = 1; index < ranges.length; index += 1) {
    if (ranges[index].start <= ranges[index - 1].end) return null;
  }

  return ranges.reduce((sum, range) => sum + range.end - range.start + 1, 0);
};

const reserveTeacherQuotaPages = async (
  transaction,
  { empNo, semesterNo, pageCount }
) => {
  const result = await new sql.Request(transaction)
    .input("emp_no", sql.NVarChar(100), empNo)
    .input("semester_no", sql.NVarChar(100), semesterNo)
    .input("page_count", sql.Int, pageCount)
    .query(`
      UPDATE TeacherQuota
      SET ReservedPages = ISNULL(ReservedPages, 0) + @page_count
      WHERE Emp_No = @emp_no
        AND SemesterNo = @semester_no
        AND ISNULL(TotalPages, 0) - ISNULL(UsedPages, 0) - ISNULL(ReservedPages, 0) >= @page_count
    `);

  return result.rowsAffected.some((count) => count > 0);
};

const updateTeacherQuotaForOrder = async (
  transaction,
  orderId,
  nextStatus
) => {
  const orderResult = await new sql.Request(transaction)
    .input("order_id", sql.Int, Number(orderId))
    .query(`
      SELECT Emp_No, SemesterNo, PageCount, QuotaStatus
      FROM dbo.TeacherQuotaPrintOrder
      WHERE order_id = @order_id
    `);
  const quotaOrder = orderResult.recordset[0];
  if (!quotaOrder || quotaOrder.QuotaStatus !== "reserved") return;

  const isCompleted = nextStatus === "completed" || nextStatus === "delivered";
  const targetStatus = isCompleted ? "used" : "released";
  const claimed = await new sql.Request(transaction)
    .input("order_id", sql.Int, Number(orderId))
    .input("quota_status", sql.VarChar(20), targetStatus)
    .query(`
      UPDATE dbo.TeacherQuotaPrintOrder
      SET QuotaStatus = @quota_status
      WHERE order_id = @order_id AND QuotaStatus = 'reserved'
    `);

  if (!claimed.rowsAffected.some((count) => count > 0)) return;

  const quotaUpdate = await new sql.Request(transaction)
    .input("emp_no", sql.NVarChar(100), quotaOrder.Emp_No)
    .input("semester_no", sql.NVarChar(100), quotaOrder.SemesterNo)
    .input("page_count", sql.Int, quotaOrder.PageCount)
    .input("is_completed", sql.Bit, isCompleted)
    .query(`
      UPDATE TeacherQuota
      SET ReservedPages = ISNULL(ReservedPages, 0) - @page_count,
          UsedPages = ISNULL(UsedPages, 0) +
            CASE WHEN @is_completed = 1 THEN @page_count ELSE 0 END
      WHERE Emp_No = @emp_no
        AND SemesterNo = @semester_no
        AND ISNULL(ReservedPages, 0) >= @page_count
    `);

  if (!quotaUpdate.rowsAffected.some((count) => count > 0)) {
    throw new Error("Unable to reconcile the teacher's reserved quota pages");
  }
};

module.exports = {
  countSelectedPages,
  ensureTeacherQuotaOrderTable,
  reserveTeacherQuotaPages,
  updateTeacherQuotaForOrder,
};
