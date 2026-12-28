const router = require('express').Router();
const fs = require('node:fs/promises');
const { z } = require('zod');
const config = require('../config');
const { requireAuth } = require('../middleware/auth');
const { upload, audioChecked } = require('../middleware/upload');
const { validate, HttpError } = require('../middleware/common');
const { Business, User } = require('../models/global');
const { Customer, Invoice, VoiceCommand } = require('../models/tenant');
const commands = require('../services/commands');
const dashboard = require('../services/dashboard');
const ai = require('../ai/client');
const { currentTenant } = require('../tenancy/context');

router.use(requireAuth('owner'));
const LANGS = config.languages;

router.get('/me', async (req, res) => {
  const biz = await Business.findById(currentTenant()).lean();
  res.json({ role: 'owner', language: biz.language, businessName: biz.name, onboarded: !!biz.name });
});

// Change owner UI & speech recognition language at any time after onboarding.
router.patch('/language', validate(z.strictObject({ language: z.enum(LANGS) })), async (req, res) => {
  const { language } = req.body;
  await Promise.all([
    Business.updateOne({ _id: currentTenant() }, { $set: { language } }),
    User.updateOne({ _id: req.auth.userId }, { $set: { language } }),
  ]);
  res.json({ language });
});

// Onboarding: language (chosen from native-script buttons) + business name SPOKEN.
router.post('/onboarding', upload.single('audio'), audioChecked, validate(z.object({ language: z.enum(LANGS), mockText: z.string().max(100).optional() })), async (req, res) => {
  let name = '';
  if (config.aiMode === 'mock' && req.body.mockText) name = req.body.mockText.trim();
  else if (req.file) {
    const p = await require('../services/commands').saveAudioForOnboarding(req.file.buffer);
    try { name = (await ai.transcribe({ audioPath: p, mimeType: req.file.mimetype, language: req.body.language })).text; }
    catch (e) {
      if (e.code === 'AI_UNAVAILABLE') throw new HttpError(503, 'VOICE_UNAVAILABLE', 'Speech service is unavailable right now. Please try again.');
      if (e instanceof ai.AiAudioError) throw new HttpError(e.status || 422, e.code.toUpperCase(), e.message);
      throw e;
    } finally { await fs.rm(p, { force: true }); }
  }
  if (!name) throw new HttpError(422, 'NAME_UNCLEAR', 'Could not hear the business name. Please say it again.');
  await Business.updateOne({ _id: currentTenant() }, { $set: { language: req.body.language, name: name.slice(0, 80) } });
  res.json({ language: req.body.language, businessName: name.slice(0, 80) });
});

router.get('/dashboard', async (req, res) => {
  const r = await dashboard.getSummary();
  res.set('X-Cache', r.cache).set('X-Cache-Ms', r.ms.toFixed(2));
  res.json({ ...r.summary, cache: r.cache, ms: Number(r.ms.toFixed(2)) });
});

router.get('/customers', async (req, res) => {
  res.json(await Customer.find().sort({ name: 1 }).limit(200).select('name phone').lean());
});

// Invoice list: ONE indexed query. Customer name/phone are denormalised on the invoice, so there is no
// per-row customer lookup (no N+1). Cursor pagination on (date, _id).
router.get('/invoices', validate(z.object({ limit: z.coerce.number().int().min(1).max(100).default(20), before: z.coerce.date().optional(), status: z.enum(['unpaid', 'partly_paid', 'paid']).optional() }), 'query'), async (req, res) => {
  const { limit, before, status } = req.validQuery;
  const q = {};
  if (before) q.date = { $lt: before };
  if (status) q.status = status;
  const rows = await Invoice.find(q).sort({ date: -1 }).limit(limit).select('number customerName total paid status date').lean();
  res.json(rows);
});

// ---- voice commands ----
const body = z.object({ language: z.enum(LANGS), parentId: z.string().regex(/^[a-f\d]{24}$/i).optional(), mockTranscript: z.string().max(500).optional() });

router.post('/commands/voice', upload.single('audio'), audioChecked, validate(body), async (req, res) => {
  const mock = config.aiMode === 'mock';
  if (!req.file && !(mock && req.body.mockTranscript)) throw new HttpError(422, 'AUDIO_REQUIRED', 'Audio file required');
  const cmd = await commands.submit({ audio: req.file?.buffer, mimeType: req.file?.mimetype, mockTranscript: mock ? req.body.mockTranscript : undefined, language: req.body.language, parentId: req.body.parentId, requestId: req.id });
  res.status(202).json({ id: String(cmd._id), status: cmd.status });
});

// Text-injection endpoint for tests and no-GPU demos. Disabled outside mock mode.
router.post('/commands/text', validate(z.strictObject({ text: z.string().trim().min(1).max(500), language: z.enum(LANGS).default('ur'), parentId: z.string().regex(/^[a-f\d]{24}$/i).optional() })), async (req, res) => {
  if (config.aiMode !== 'mock') throw new HttpError(404, 'NOT_FOUND', 'Route not found');
  const cmd = await commands.submit({ text: req.body.text, language: req.body.language, parentId: req.body.parentId, requestId: req.id });
  res.status(202).json({ id: String(cmd._id), status: cmd.status });
});

router.get('/commands', validate(z.object({ limit: z.coerce.number().int().min(1).max(50).default(20) }), 'query'), async (req, res) => {
  const rows = await VoiceCommand.find().sort({ createdAt: -1 }).limit(req.validQuery.limit).lean();
  res.json(rows.map((c) => commands.view(c)));
});

router.get('/commands/:id', async (req, res) => res.json(commands.view(await commands.get(req.params.id))));
router.post('/commands/:id/confirm', async (req, res) => res.status(202).json(commands.view(await commands.confirm(req.params.id, req.id))));
router.post('/commands/:id/cancel', async (req, res) => res.json(commands.view(await commands.cancel(req.params.id, req.id))));
router.post('/commands/:id/choose', validate(z.strictObject({ customerId: z.string().regex(/^[a-f\d]{24}$/i).optional(), createNew: z.boolean().optional() }).refine((b) => b.customerId || b.createNew, 'customerId or createNew required')), async (req, res) => {
  res.json(commands.view(await commands.choose(req.params.id, req.body, req.id)));
});

module.exports = router;
