// Consumer group "audit": records EVERY event (all topics) with personal data stripped.
const bus = require('../events/bus');
const T = require('../events/topics');
const { AuditEntry } = require('../models/tenant');
const { maskPhone } = require('../utils/logger');

const DROP = new Set(['transcript', 'english', 'audioPath', 'mockTranscript', 'text']);
function sanitize(o) {
  const out = {};
  for (const [k, v] of Object.entries(o)) {
    if (DROP.has(k)) continue;
    out[k] = typeof v === 'string' && /phone/i.test(k) ? maskPhone(v) : v;
  }
  return out;
}

async function handle(event, topic) {
  await AuditEntry.create({ eventId: event.eventId, type: event.type || topic, requestId: event.requestId, payload: sanitize(event), at: new Date(event.at) });
}

const start = () => bus.subscribe(T.GROUPS.AUDIT, [T.VOICE_RECEIVED, T.STATUS, T.INTERPRETED, T.CONFIRMED, T.DOMAIN], handle);
module.exports = { start, handle };
