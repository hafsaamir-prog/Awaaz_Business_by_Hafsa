// Standalone worker process (Kafka mode): pipeline, executor, notification and audit consumers + sweeper.
// The "realtime-api" consumer stays in the API process because it owns the Socket.IO connections.
const logger = require('./utils/logger');
const { connectDb, startConsumers } = require('./bootstrap');
const sweeper = require('./workers/sweeper');

(async () => {
  await connectDb();
  await startConsumers(['pipeline', 'executor', 'notification', 'audit']);
  sweeper.start();
  logger.info('workers running');
})().catch((e) => { logger.error({ err: e.message }, 'worker fatal'); process.exit(1); });
