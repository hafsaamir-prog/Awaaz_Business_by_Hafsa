// Redis hit-vs-miss evidence: needs MongoDB + Redis + a seeded tenant.   node scripts/cacheBench.js
process.env.REDIS_IN_TESTS = '1';
const mongoose = require('mongoose');
const config = require('../src/config');
const { Business } = require('../src/models/global');
const dashboard = require('../src/services/dashboard');
const cache = require('../src/services/cache');
const { runWithTenant } = require('../src/tenancy/context');

(async () => {
  await mongoose.connect(config.mongoUri);
  const biz = await Business.findOne({ ownerPhone: '+920000000001' });
  const tenantId = String(biz._id);
  await runWithTenant({ tenantId, role: 'owner' }, async () => {
    await dashboard.invalidate(tenantId);
    const rows = [];
    for (let i = 0; i < 10; i++) { const r = await dashboard.getSummary(); rows.push({ call: i + 1, cache: r.cache, ms: r.ms.toFixed(2) }); }
    console.table(rows);
    await dashboard.invalidate(tenantId);
    const r = await dashboard.getSummary();
    console.log(`after invalidation (an event arrived): ${r.cache} ${r.ms.toFixed(2)} ms`);
  });
  await cache.close(); await mongoose.disconnect();
})();
