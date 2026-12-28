// Business day boundaries use Pakistan time (UTC+5, no DST).
const OFFSET_MS = 5 * 3600 * 1000;

function startOfPeriod(period, now = new Date()) {
  const local = new Date(now.getTime() + OFFSET_MS);
  local.setUTCHours(0, 0, 0, 0);
  if (period === 'week') local.setUTCDate(local.getUTCDate() - 6);
  if (period === 'month') local.setUTCDate(1);
  return new Date(local.getTime() - OFFSET_MS);
}

module.exports = { startOfPeriod };
