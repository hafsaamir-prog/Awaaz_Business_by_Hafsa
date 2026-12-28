// Tenant-isolation proof. Run: MONGO_URI=mongodb://127.0.0.1:27017/awaaz_tenant_check npm run tenant
// Uses a DEDICATED database (dropped at start), the in-memory event bus and mock AI. No Kafka/Redis needed.
process.env.NODE_ENV = 'test';
process.env.EVENT_BUS = 'memory';
process.env.AI_MODE = 'mock';
process.env.REDIS_IN_TESTS = '';
const http = require('node:http');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');
const { io: ioc } = require('socket.io-client');
const config = require('../src/config');
const createApp = require('../src/app');
const { startConsumers } = require('../src/bootstrap');
const realtime = require('../src/realtime/io');
const bus = require('../src/events/bus');
const { Invoice } = require('../src/models/tenant');
const { runWithTenant } = require('../src/tenancy/context');
const cache = require('../src/services/cache');

const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${info}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function login(app, phone, role = 'owner') {
  let code; const orig = console.log;
  console.log = (m) => { const x = /-> (\d{6})/.exec(String(m)); if (x) code = x[1]; };
  await request(app).post('/api/auth/otp/request').send({ phone, role });
  console.log = orig;
  const r = await request(app).post('/api/auth/otp/verify').send({ phone, role, code });
  return { token: r.body.accessToken, auth: { Authorization: `Bearer ${r.body.accessToken}` } };
}
const run = async (app, s, text) => {
  const r = await request(app).post('/api/owner/commands/text').set(s.auth).send({ text, language: 'ur' });
  await bus.idle();
  await request(app).post(`/api/owner/commands/${r.body.id}/confirm`).set(s.auth);
  await bus.idle();
  return r.body.id;
};

(async () => {
  const uri = process.env.MONGO_URI;
  if (!uri || !/tenant_check|test/.test(uri)) { console.error('Set MONGO_URI to a dedicated test database (name must contain "test" or "tenant_check").'); process.exit(2); }
  await mongoose.connect(uri); await mongoose.connection.dropDatabase(); await mongoose.syncIndexes();
  const app = await createApp(); await startConsumers();
  const server = http.createServer(app); realtime.init(server);
  await new Promise((r) => server.listen(0, r));
  const url = `http://127.0.0.1:${server.address().port}`;

  const A = await login(app, '0300-1000001'); const B = await login(app, '0300-2000002');
  for (const [s, n] of [[A, 'Business A'], [B, 'Business B']]) await request(app).post('/api/owner/onboarding').set(s.auth).field('language', 'ur').field('mockText', n);
  const tA = jwt.decode(A.token).tenantId; const tB = jwt.decode(B.token).tenantId;

  // sockets
  const got = { A: [], B: [] };
  const sock = (s, key) => { const c = ioc(url, { auth: { token: s.token } }); c.on('command:status', (d) => got[key].push(d)); return c; };
  const sA = sock(A, 'A'); const sB = sock(B, 'B'); await sleep(300);

  await run(app, A, 'Add a new customer, Ahmed, phone number 0301-5550001');
  await run(app, B, 'Add a new customer, Bilal, phone number 0301-5550002');
  await run(app, A, 'Send an invoice of Rs. 1,000 to Ahmed for tea');
  await run(app, B, 'Add a new customer, Ahmed, phone number 0301-5550003');
  await run(app, B, 'Send an invoice of Rs. 7,000 to Bilal for rice');

  const custA = (await request(app).get('/api/owner/customers').set(A.auth)).body.map((c) => c.name);
  const custB = (await request(app).get('/api/owner/customers').set(B.auth)).body.map((c) => c.name);
  check('1. A never sees B\'s customers', custA.includes('Ahmed') && !custA.includes('Bilal'), JSON.stringify(custA));
  check('2. B never sees A\'s customers (B has its own Ahmed)', custB.includes('Bilal') && custB.filter((n) => n === 'Ahmed').length === 1);
  const invA = (await request(app).get('/api/owner/invoices').set(A.auth)).body; const invB = (await request(app).get('/api/owner/invoices').set(B.auth)).body;
  check('3. same invoice number in both tenants (uniqueness is per tenant)', invA[0]?.number === 'INV-0001' && invB[0]?.number === 'INV-0001');
  check('4. totals are separate (A=1000, B=7000)', invA[0].total === 1000 && invB[0].total === 7000);

  let threw = false; try { await Invoice.find().exec(); } catch (e) { threw = /No tenant context/.test(e.message); }
  check('5. model query with no tenant context is refused (fail closed)', threw);

  const idA = (await request(app).get('/api/owner/commands').set(A.auth)).body[0].id;
  const steal = await request(app).get(`/api/owner/commands/${idA}`).set(B.auth);
  check('6. B cannot read A\'s command by id (404)', steal.status === 404);
  const steal2 = await request(app).post(`/api/owner/commands/${idA}/confirm`).set(B.auth);
  check('7. B cannot confirm A\'s command', steal2.status === 404 || steal2.status === 409);

  const hdr = await request(app).get('/api/owner/customers').set(A.auth).set('x-tenant-id', tB).set('x-campus', tB);
  check('8. a client-chosen tenant header is ignored (still A\'s data)', hdr.body.every((c) => c.name !== 'Bilal'));
  const forged = jwt.sign({ sub: 'x', role: 'owner', tenantId: tB }, 'wrong-secret');
  check('9. forged token naming tenant B is rejected (401)', (await request(app).get('/api/owner/customers').set('Authorization', `Bearer ${forged}`)).status === 401);

  const cust = await login(app, '0301-5550001', 'customer');
  const ci = (await request(app).get('/api/customer/invoices').set(cust.auth)).body;
  check('10. customer sees only invoices addressed to their phone', ci.length === 1 && ci[0].total === 1000 && ci[0].businessName === 'Business A');
  check('11. customer token cannot use owner routes (403)', (await request(app).get('/api/owner/customers').set(cust.auth)).status === 403);
  check('12. owner token cannot use customer routes (403)', (await request(app).get('/api/customer/invoices').set(A.auth)).status === 403);

  await sleep(200);
  const aIds = new Set(got.A.map((e) => e.id)); const bIds = new Set(got.B.map((e) => e.id));
  check('13. Socket.IO: owner B received none of A\'s command status events', got.A.length > 0 && got.B.length > 0 && [...aIds].every((i) => !bIds.has(i)), `A=${got.A.length} B=${got.B.length}`);
  check('14. room names carry the tenant', realtime.ownerRoom(tA) !== realtime.ownerRoom(tB) && realtime.ownerRoom(tA).includes(tA) && realtime.customerRoom(tA, '+1').includes(tA));
  check('15. cache keys carry the tenant (a key without the tenant would leak)', cache.key(tA, 'dashboard') !== cache.key(tB, 'dashboard'));
  const dashA = (await request(app).get('/api/owner/dashboard').set(A.auth)).body; const dashB = (await request(app).get('/api/owner/dashboard').set(B.auth)).body;
  check('16. dashboards are separate (A sales 1000, B sales 7000)', dashA.todaySales === 1000 && dashB.todaySales === 7000);
  const n = await runWithTenant({ tenantId: tA, role: 'owner' }, async () => await Invoice.countDocuments());
  check('17. even inside A\'s context only A\'s invoice is counted', n === 1);

  sA.close(); sB.close(); await realtime.close(); server.close(); await bus.close(); await mongoose.disconnect();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
