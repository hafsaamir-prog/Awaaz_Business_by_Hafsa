const { Invoice, VoiceCommand } = require('../models/tenant');
const cache = require('./cache');
const config = require('../config');
const { currentTenant } = require('../tenancy/context');
const { startOfPeriod } = require('../utils/dates');

async function compute() {
  const from = startOfPeriod('today');
  const [sales, dues] = await Promise.all([
    Invoice.aggregate([{ $match: { date: { $gte: from } } }, { $group: { _id: null, total: { $sum: '$total' }, count: { $sum: 1 } } }]),
    Invoice.aggregate([{ $match: { status: { $ne: 'paid' } } }, { $group: { _id: null, due: { $sum: { $subtract: ['$total', '$paid'] } }, count: { $sum: 1 } } }]),
  ]);
  return {
    todaySales: sales[0]?.total || 0, todayInvoices: sales[0]?.count || 0,
    pendingDues: dues[0]?.due || 0, unpaidInvoices: dues[0]?.count || 0,
  };
}

// Returns { summary, cache: 'hit'|'miss'|'bypass', ms }
async function getSummary() {
  const r = await cache.cached(currentTenant(), 'dashboard', config.cacheTtlSec, compute);
  return { summary: r.value, cache: r.cache, ms: r.ms };
}

const invalidate = (tenantId) => cache.invalidate(tenantId, 'dashboard');

module.exports = { getSummary, invalidate, compute };
