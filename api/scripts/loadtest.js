// Load test for the report (cache on vs. off).  Needs the API running + a seeded tenant:
//   node scripts/seed.js 50000 ; EVENT_BUS=memory AI_MODE=mock OTP_PROVIDER=file npm start
//   node scripts/loadtest.js
// Logs in as the seeded owner by minting a token with the SAME secrets the API uses (dev only).
const autocannon = require('autocannon');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const config = require('../src/config');
const { Business } = require('../src/models/global');

(async () => {
  await mongoose.connect(config.mongoUri);
  const biz = await Business.findOne({ ownerPhone: '+920000000001' });
  await mongoose.disconnect();
  if (!biz) { console.error('Run scripts/seed.js first'); process.exit(1); }
  const token = jwt.sign({ sub: 'loadtest', role: 'owner', tenantId: String(biz._id), phone: '+920000000001' }, config.jwtAccessSecret, { expiresIn: '10m' });
  const url = `http://127.0.0.1:${config.port}`;
  const run = (title, path) => new Promise((res) => {
    autocannon({ url: url + path, connections: 50, duration: 15, headers: { Authorization: `Bearer ${token}` } }, (e, r) => {
      console.log(`${title.padEnd(34)} ${String(Math.round(r.requests.average)).padStart(6)} req/s   p50 ${r.latency.p50} ms   p99 ${r.latency.p99} ms   non-2xx ${r.non2xx}`);
      res();
    });
  });
  console.log('(run once with Redis stopped and once with Redis running to get the before/after rows)');
  await run('GET /api/owner/dashboard', '/api/owner/dashboard');
  await run('GET /api/owner/invoices?limit=20', '/api/owner/invoices?limit=20');
  await run('GET /health', '/health');
})();
