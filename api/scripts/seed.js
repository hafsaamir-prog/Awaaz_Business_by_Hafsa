// Seeds one tenant with N invoices (default 50,000) for the EXPLAIN / N+1 / cache / load-test evidence.
//   node scripts/seed.js 50000
process.env.EVENT_BUS = 'memory';
const mongoose = require('mongoose');
const config = require('../src/config');
require('../src/models/global');
const { Business } = require('../src/models/global');
const { Customer, Invoice } = require('../src/models/tenant');
const { runWithTenant } = require('../src/tenancy/context');

(async () => {
  const N = Number(process.argv[2] || 50000);
  await mongoose.connect(config.mongoUri);
  await mongoose.syncIndexes();
  const biz = await Business.findOneAndUpdate({ ownerPhone: '+920000000001' }, { $setOnInsert: { name: 'Seed Traders', language: 'ur' } }, { upsert: true, new: true });
  const tenantId = String(biz._id);
  await runWithTenant({ tenantId, role: 'owner' }, async () => {
    await Invoice.deleteMany({}); await Customer.deleteMany({});
    const customers = await Customer.insertMany(Array.from({ length: 500 }, (_, i) => ({ name: `Customer ${i}`, phone: `+92301${String(1000000 + i)}` })));
    const docs = Array.from({ length: N }, (_, i) => {
      const c = customers[i % customers.length]; const total = 500 + (i % 50) * 100; const paid = i % 3 === 0 ? total : i % 3 === 1 ? 0 : total / 2;
      return { number: `INV-${String(i + 1).padStart(6, '0')}`, customerId: c._id, customerName: c.name, customerPhone: c.phone, businessName: biz.name, items: [{ name: 'item', quantity: 1, unitPrice: total }], total, paid, status: paid >= total ? 'paid' : paid > 0 ? 'partly_paid' : 'unpaid', date: new Date(Date.now() - (i % 90) * 86400000) };
    });
    for (let i = 0; i < docs.length; i += 5000) await Invoice.insertMany(docs.slice(i, i + 5000));
  });
  console.log(`seeded tenant ${tenantId} with ${N} invoices`);
  await mongoose.disconnect();
})();
