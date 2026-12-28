// Housekeeping: (1) expire pending commands, (2) delete orphaned audio older than 10 minutes.
// The expiry query must run inside each tenant's context (the tenant plugin fails closed otherwise).
const fs = require('node:fs/promises');
const path = require('node:path');
const config = require('../config');
const { Business } = require('../models/global');
const { VoiceCommand } = require('../models/tenant');
const { runWithTenant } = require('../tenancy/context');
const bus = require('../events/bus');
const T = require('../events/topics');
const logger = require('../utils/logger');

async function sweepOnce() {
  const businesses = await Business.find({}, '_id').lean();
  for (const b of businesses) {
    const tenantId = String(b._id);
    await runWithTenant({ tenantId, role: 'owner' }, async () => {
      const stale = await VoiceCommand.find({ status: { $in: ['ready', 'needs_input'] }, expiresAt: { $lt: new Date() } }).select('_id').lean();
      for (const c of stale) {
        await VoiceCommand.updateOne({ _id: c._id, status: { $in: ['ready', 'needs_input'] } }, { $set: { status: 'expired' } });
        await bus.publish(T.STATUS, 'command.status', tenantId, { commandId: String(c._id), status: 'expired' }).catch(() => {});
      }
    });
  }
  try {
    for (const f of await fs.readdir(config.audio.dir)) {
      const p = path.join(config.audio.dir, f);
      if (Date.now() - (await fs.stat(p)).mtimeMs > 10 * 60 * 1000) await fs.rm(p, { force: true });
    }
  } catch { /* audio dir may not exist yet */ }
}

function start(everyMs = 30_000) {
  const t = setInterval(() => sweepOnce().catch((e) => logger.warn({ err: e.message }, 'sweep failed')), everyMs);
  t.unref();
  return () => clearInterval(t);
}

module.exports = { start, sweepOnce };
