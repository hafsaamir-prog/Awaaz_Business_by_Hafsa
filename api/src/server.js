const http = require('node:http');
const config = require('./config');
const logger = require('./utils/logger');
const createApp = require('./app');
const { connectDb, startConsumers } = require('./bootstrap');
const io = require('./realtime/io');
const sweeper = require('./workers/sweeper');
const bus = require('./events/bus');

async function start() {
  await connectDb();
  const app = await createApp();
  const server = http.createServer(app);
  io.init(server);

  // A broken/missing Kafka must never stop the API: consumers start in the background and retry on failure.
  const all = ['pipeline', 'executor', 'notification', 'audit', 'realtime'];
  const mine = config.eventBus === 'memory' || process.env.RUN_WORKERS === 'true' ? all : ['realtime'];
  startConsumers(mine).catch((e) => logger.error({ err: e.message }, 'consumers failed'));
  if (mine.length === all.length) sweeper.start();

  server.listen(config.port, () => logger.info({ port: config.port, bus: config.eventBus, ai: config.aiMode }, 'Awaaz API listening'));
  const stop = async () => { await bus.close(); await io.close(); server.close(() => process.exit(0)); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}

start().catch((e) => { logger.error({ err: e.message }, 'fatal startup error'); process.exit(1); });
