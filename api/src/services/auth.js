const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const config = require('../config');
const { Business, User, OtpCode, OtpRequest, RefreshToken, CustomerLink } = require('../models/global');
const { getProvider } = require('./otpProviders');
const { normalizePhone } = require('../actions/schemas');

class AuthError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

async function requestOtp(rawPhone, role) {
  const phone = normalizePhone(rawPhone);
  // per-phone rate limit: N codes per hour (IP limits are applied in the router)
  const recent = await OtpRequest.countDocuments({ phone, createdAt: { $gte: new Date(Date.now() - 3600_000) } });
  if (recent >= config.otp.requestsPerHour) throw new AuthError(429, 'OTP_RATE_LIMIT', 'Too many codes requested. Try again later.');
  await OtpRequest.create({ phone });
  // A customer can only log in if some business has added their phone. We answer identically either way
  // so the endpoint cannot be used to discover which phones are customers.
  if (role === 'customer' && !(await CustomerLink.exists({ phone }))) return { sent: true };
  const code = String(crypto.randomInt(100000, 1000000)); // 6 digits
  await OtpCode.deleteMany({ phone, role });
  await OtpCode.create({ phone, role, codeHash: await bcrypt.hash(code, 8), expiresAt: new Date(Date.now() + config.otp.ttlSec * 1000) });
  await getProvider().send(phone, code);
  return { sent: true, ttlSec: config.otp.ttlSec };
}

function signTokens(user) {
  const base = { sub: String(user._id), role: user.role, tenantId: user.tenantId || null, phone: user.phone };
  const jti = crypto.randomUUID();
  const accessToken = jwt.sign(base, config.jwtAccessSecret, { expiresIn: config.accessTtl });
  const refreshToken = jwt.sign({ sub: base.sub, jti }, config.jwtRefreshSecret, { expiresIn: config.refreshTtl });
  return { accessToken, refreshToken, jti };
}

async function issue(user) {
  const t = signTokens(user);
  const { exp } = jwt.decode(t.refreshToken);
  await RefreshToken.create({ userId: String(user._id), jtiHash: sha(t.jti), expiresAt: new Date(exp * 1000) });
  return { accessToken: t.accessToken, refreshToken: t.refreshToken };
}

async function verifyOtp(rawPhone, role, code) {
  const phone = normalizePhone(rawPhone);
  const rec = await OtpCode.findOne({ phone, role }).sort({ createdAt: -1 });
  if (!rec || rec.expiresAt < new Date()) throw new AuthError(401, 'OTP_INVALID', 'Invalid or expired code');
  if (rec.attempts >= config.otp.maxAttempts) { await rec.deleteOne(); throw new AuthError(429, 'OTP_LOCKED', 'Too many attempts. Request a new code.'); }
  const ok = await bcrypt.compare(String(code), rec.codeHash);
  if (!ok) { rec.attempts += 1; await rec.save(); throw new AuthError(401, 'OTP_INVALID', 'Invalid or expired code'); }
  await rec.deleteOne(); // single use

  let user = await User.findOne({ phone, role });
  let isNew = false;
  if (!user) {
    isNew = true;
    if (role === 'owner') {
      // first login of a new phone creates a new business (tenant)
      const biz = await Business.create({ language: 'ur', ownerPhone: phone, name: '' });
      user = await User.create({ phone, role, tenantId: String(biz._id), language: 'ur' });
    } else {
      user = await User.create({ phone, role });
    }
  }
  const tokens = await issue(user);
  const biz = role === 'owner' ? await Business.findById(user.tenantId).lean() : null;
  return { ...tokens, user: { role, language: biz?.language || user.language, businessName: biz?.name || '', onboarded: role === 'customer' || !!biz?.name, isNew } };
}

async function refresh(refreshToken) {
  let p;
  try { p = jwt.verify(refreshToken, config.jwtRefreshSecret); } catch { throw new AuthError(401, 'REFRESH_INVALID', 'Invalid refresh token'); }
  const stored = await RefreshToken.findOneAndDelete({ jtiHash: sha(p.jti) }); // rotation: one use only
  if (!stored) { await RefreshToken.deleteMany({ userId: p.sub }); throw new AuthError(401, 'REFRESH_REUSED', 'Refresh token already used'); }
  const user = await User.findById(p.sub);
  if (!user) throw new AuthError(401, 'REFRESH_INVALID', 'Unknown user');
  return issue(user);
}

async function logout(refreshToken) {
  try { const p = jwt.verify(refreshToken, config.jwtRefreshSecret); await RefreshToken.deleteOne({ jtiHash: sha(p.jti) }); } catch {}
}

const linkCustomer = async (phone, tenantId) => {
  if (!phone) return;
  await CustomerLink.updateOne({ phone, tenantId }, { $setOnInsert: { phone, tenantId } }, { upsert: true });
};

module.exports = { requestOtp, verifyOtp, refresh, logout, AuthError, linkCustomer };
