// Collections that exist OUTSIDE tenant scope: the tenant registry and authentication state.
// Nothing here stores business data; services must not put business data in these.
const mongoose = require('mongoose');
const { Schema } = mongoose;

const Business = mongoose.model('Business', new Schema({
  name: { type: String, default: '' },
  language: { type: String, enum: ['ur', 'pa', 'ps', 'sd', 'skr'], required: true },
  ownerPhone: { type: String, required: true, unique: true },
}, { timestamps: true }));

// A person is identified by phone. Owners belong to exactly one business.
const User = mongoose.model('User', new Schema({
  phone: { type: String, required: true },
  role: { type: String, enum: ['owner', 'customer'], required: true },
  tenantId: { type: String }, // owners only
  language: { type: String, default: 'ur' },
}, { timestamps: true }).index({ phone: 1, role: 1 }, { unique: true }));

// OTP codes are stored hashed, expire (TTL index) and count attempts.
const OtpCode = mongoose.model('OtpCode', new Schema({
  phone: { type: String, required: true, index: true },
  role: { type: String, required: true },
  codeHash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
}, { timestamps: true }));

// One row per code request, kept for an hour. OtpCode rows are replaced and expire sooner, so they cannot be counted.
const OtpRequest = mongoose.model('OtpRequest', new Schema({
  phone: { type: String, required: true, index: true },
  createdAt: { type: Date, default: Date.now, expires: 3600 },
}));

// Refresh tokens are rotated; only a hash of the jti is stored so a stolen DB cannot mint tokens.
const RefreshToken = mongoose.model('RefreshToken', new Schema({
  userId: { type: String, required: true, index: true },
  jtiHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
}, { timestamps: true }));

// Which businesses a customer phone belongs to. Lets a customer log in (no business created for them)
// and lets the realtime layer join the right tenant-scoped rooms. Holds no business data.
const CustomerLink = mongoose.model('CustomerLink', new Schema({
  phone: { type: String, required: true },
  tenantId: { type: String, required: true },
}, { timestamps: true }).index({ phone: 1, tenantId: 1 }, { unique: true }));

module.exports = { Business, User, OtpCode, OtpRequest, RefreshToken, CustomerLink };
