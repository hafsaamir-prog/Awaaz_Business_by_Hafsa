module.exports = {
  VOICE_RECEIVED: 'voice.command.received',
  STATUS: 'command.status',
  INTERPRETED: 'command.interpreted',
  CONFIRMED: 'command.confirmed',
  DOMAIN: 'domain.event', // type field: invoice.created, payment.recorded, customer.created, ...
  DLQ: 'events.dlq',
  // consumer groups
  GROUPS: {
    PIPELINE: 'pipeline-worker',
    EXECUTOR: 'executor',
    NOTIFY: 'notification',
    AUDIT: 'audit',
    REALTIME: 'realtime-api',
  },
};
