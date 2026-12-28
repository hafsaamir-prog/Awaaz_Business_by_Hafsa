// EXPLAIN evidence for the report: run seed first, then   node scripts/explain.js
// Prints stage / docs examined / ms for the main queries WITH and WITHOUT the tenant index, and the N+1 comparison.
const mongoose = require('mongoose');
const config = require('../src/config');
const { Business } = require('../src/models/global');
const { Invoice, Customer } = require('../src/models/tenant');
const { runWithTenant } = require('../src/tenancy/context');

const stages = (s) => { const out = []; (function walk(n) { if (!n) return; out.push(n.stage); walk(n.inputStage); (n.inputStages || []).forEach(walk); })(s); return out.join('>'); };
const report = (label, ex) => { const s = ex.executionStats; console.log(label.padEnd(46), stages(s.executionStages).padEnd(28), String(s.totalDocsExamined).padStart(7), 'docs', String(s.executionTimeMillis).padStart(5), 'ms'); };

(async () => {
  await mongoose.connect(config.mongoUri);
  const biz = await Business.findOne({ ownerPhone: '+920000000001' });
  if (!biz) { console.error('Run: node scripts/seed.js first'); process.exit(1); }
  const tenantId = String(biz._id);
  const coll = Invoice.collection; // raw collection ONLY for EXPLAIN evidence, never in services
  const q = { tenantId, status: 'unpaid' };
  console.log('query'.padEnd(46), 'plan'.padEnd(28), 'examined', 'time');

  // BEFORE: drop the secondary indexes, keep _id and the unique number index
  const keep = ['_id_', 'tenantId_1_number_1'];
  const idx = await coll.indexes();
  for (const i of idx) if (!keep.includes(i.name) && !i.name.startsWith('tenantId_1_number')) await coll.dropIndex(i.name).catch(() => {});
  report('BEFORE: unpaid invoices of tenant (sorted)', await coll.find(q).sort({ date: -1 }).limit(20).explain('executionStats'));
  report('BEFORE: tenant invoices newest first', await coll.find({ tenantId }).sort({ date: -1 }).limit(20).explain('executionStats'));
  await Invoice.syncIndexes();
  report('AFTER : unpaid invoices of tenant (sorted)', await coll.find(q).sort({ date: -1 }).limit(20).explain('executionStats'));
  report('AFTER : tenant invoices newest first', await coll.find({ tenantId }).sort({ date: -1 }).limit(20).explain('executionStats'));
  const c = await runWithTenant({ tenantId, role: 'owner' }, async () => await Customer.findOne().lean());
  report('AFTER : one customer\'s invoices', await coll.find({ tenantId, customerId: c._id }).sort({ date: -1 }).limit(20).explain('executionStats'));

  // N+1: list 100 invoices with the customer's name
  mongoose.set('debug', false);
  let n = 0; const count = () => { n++; };
  mongoose.set('debug', count);
  await runWithTenant({ tenantId, role: 'owner' }, async () => {
    n = 0; let t = Date.now();
    const rows = await Invoice.find().sort({ date: -1 }).limit(100).lean();
    for (const r of rows) await Customer.findById(r.customerId).lean();
    console.log(`\nN+1 loop:        ${n} queries, ${Date.now() - t} ms`);
    n = 0; t = Date.now();
    await Invoice.find().sort({ date: -1 }).limit(100).populate('customerId', 'name').lean();
    console.log(`populate:        ${n} queries, ${Date.now() - t} ms`);
    n = 0; t = Date.now();
    await Invoice.find().sort({ date: -1 }).limit(100).select('number customerName total status').lean();
    console.log(`denormalised:    ${n} query,   ${Date.now() - t} ms   <- what GET /api/owner/invoices does`);
  });
  await mongoose.disconnect();
})();
