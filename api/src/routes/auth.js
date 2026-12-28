const router = require('express').Router();
const { z } = require('zod');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const auth = require('../services/auth');
const { validate } = require('../middleware/common');

const phone = z.string().trim().regex(/^\+?[0-9\-\s]{10,15}$/, 'invalid phone number');
const role = z.enum(['owner', 'customer']).default('owner');

// Per-IP limiter on top of the per-phone limit inside services/auth.js
const strict = rateLimit({ windowMs: 15 * 60 * 1000, limit: config.isTest ? 1000 : 20, standardHeaders: true, legacyHeaders: false, message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try later.' } } });
router.use(strict);

router.post('/otp/request', validate(z.strictObject({ phone, role })), async (req, res) => {
  res.json(await auth.requestOtp(req.body.phone, req.body.role));
});

router.post('/otp/verify', validate(z.strictObject({ phone, role, code: z.string().regex(/^\d{6}$/) })), async (req, res) => {
  res.json(await auth.verifyOtp(req.body.phone, req.body.role, req.body.code));
});

router.post('/refresh', validate(z.strictObject({ refreshToken: z.string().min(20) })), async (req, res) => {
  res.json(await auth.refresh(req.body.refreshToken));
});

router.post('/logout', validate(z.strictObject({ refreshToken: z.string().min(20) })), async (req, res) => {
  await auth.logout(req.body.refreshToken);
  res.status(204).end();
});

module.exports = router;
