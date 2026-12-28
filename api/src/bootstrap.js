// Shared wiring used by server.js, workers entry point and tests.
const mongoose = require('mongoose');
const config = require('./config');
const logger = require('./utils/logger');
require('./models/global');
require('./models/tenant');

async function connectDb(uri = config.mongoUri) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  await mongoose.syncIndexes(); // unique / TTL / tenant indexes must exist before traffic
}

// Start the consumer groups. In kafka mode the API normally runs only "realtime-api" and a separate
// process (npm run workers) runs the rest; with the memory bus everything runs in one process.
async function startConsumers(which = ['pipeline', 'executor', 'notification', 'audit', 'realtime']) {
  const mods = { pipeline: './workers/pipeline', executor: './workers/executor', notification: './workers/notification', audit: './workers/audit', realtime: './workers/realtime' };
  for (const name of which) {
    try { await require(mods[name]).start(); logger.info({ consumer: name }, 'consumer started'); }
    catch (e) { logger.error({ consumer: name, err: e.message }, 'consumer failed to start (voice features degraded)'); }
  }
}

module.exports = { connectDb, startConsumers };
