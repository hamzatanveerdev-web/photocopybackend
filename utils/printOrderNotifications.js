const { sql } = require("../db");

async function notifyPhotocopierOfPrintOrder(
  executor,
  { photocopierId, orderId, requesterId, requesterRole, orderType }
) {
  const message = `New ${orderType} print request #${orderId} from ${requesterRole} ${requesterId}.`;

  await new sql.Request(executor)
    .input("receiver_id", sql.VarChar(50), String(photocopierId))
    .input("sender_id", sql.VarChar(50), String(requesterId))
    .input("sender_role", sql.VarChar(20), requesterRole)
    .input("notification_type", sql.VarChar(50), "NEW_PRINT_ORDER")
    .input("title", sql.VarChar(200), "New Print Request")
    .input("message", sql.VarChar(500), message)
    .input("order_id", sql.Int, Number(orderId))
    .query(`
      INSERT INTO Notifications (
        receiver_id, receiver_role, sender_id, sender_role,
        notification_type, title, message, reference_id, reference_type, is_read
      )
      VALUES (
        @receiver_id, 'shopkeeper', @sender_id, @sender_role,
        @notification_type, @title, @message, @order_id, 'ORDER', 0
      )
    `);
}

module.exports = notifyPhotocopierOfPrintOrder;
