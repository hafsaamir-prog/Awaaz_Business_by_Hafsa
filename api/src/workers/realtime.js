// Consumer group "realtime-api" (runs inside the API process, next to Socket.IO):
//  - command.status / command.interpreted -> live status to the owner room
//  - domain.event -> invalidate the tenant-scoped dashboard cache + push to owner / customer rooms
const bus = require('../events/bus');
const T = require('../events/topics');
const io = require('../realtime/io');
const dashboard = require('../services/dashboard');

async function handle(event, topic) {
  const tid = event.tenantId;
  if (topic === T.STATUS) return io.emitToTenant(tid, 'command:status', { id: event.commandId, status: event.status, command: event.command });
  if (topic === T.INTERPRETED) return;
  if (topic === T.DOMAIN) {
    if (event.type === 'notification.created') {
      return io.emitToCustomer(tid, event.customerPhone, 'notification', { id: event.notificationId, kind: event.kind, message: event.message, businessName: event.businessName });
    }
    await dashboard.invalidate(tid); // cache invalidation driven by events
    io.emitToTenant(tid, 'dashboard:stale', { type: event.type });
  }
}

const start = () => bus.subscribe(T.GROUPS.REALTIME, [T.STATUS, T.INTERPRETED, T.DOMAIN], handle);
module.exports = { start, handle };
