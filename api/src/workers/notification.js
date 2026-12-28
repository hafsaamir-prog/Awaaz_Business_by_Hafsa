// Consumer group "notification": domain events -> in-app notification for the customer (simulated delivery,
// no SMS/WhatsApp). Persists a Notification row, then announces notification.created for the realtime layer.
const bus = require('../events/bus');
const T = require('../events/topics');
const { Notification } = require('../models/tenant');

const KIND = { 'invoice.created': 'invoice', 'payment.recorded': 'payment', 'reminder.sent': 'reminder', 'invoice.discounted': 'discount' };

async function handle(event) {
  const kind = KIND[event.type];
  if (!kind || !event.customerPhone) return; // not a customer-facing event, or customer has no phone
  const message = { number: event.number || event.invoiceNumber, total: event.total, amount: event.amount, amountDue: event.amountDue, discount: event.discount, newTotal: event.newTotal, left: event.left };
  const n = await Notification.create({ customerPhone: event.customerPhone, businessName: event.businessName, kind, message });
  await bus.publish(T.DOMAIN, 'notification.created', event.tenantId, {
    customerPhone: event.customerPhone, notificationId: String(n._id), kind, message, businessName: event.businessName,
  }, event.requestId);
}

const start = () => bus.subscribe(T.GROUPS.NOTIFY, [T.DOMAIN], handle);
module.exports = { start, handle };
