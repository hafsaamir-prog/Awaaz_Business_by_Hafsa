// Command lifecycle:
//  listening -> understanding -> (needs_input) -> ready -> executing -> done
//                     \-> unsupported | failed | cancelled | expired
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('../config');
const bus = require('../events/bus');
const T = require('../events/topics');
const { VoiceCommand } = require('../models/tenant');
const { currentTenant } = require('../tenancy/context');
const { HttpError } = require('../middleware/common');
const { summarize } = require('../actions/catalogue');
const { resolveCustomers } = require('./resolve');

const expiry = () => new Date(Date.now() + config.pendingTtlSec * 1000);

async function saveAudio(buffer) {
  await fs.mkdir(config.audio.dir, { recursive: true, mode: 0o700 });
  const p = path.join(config.audio.dir, `${crypto.randomUUID()}.audio`);
  await fs.writeFile(p, buffer, { mode: 0o600 });
  return p;
}

// Called by the API when the owner speaks (or injects text in mock mode).
async function submit({ audio, mimeType, text, mockTranscript, language, parentId, requestId }) {
  const tenantId = currentTenant();
  const cmd = await VoiceCommand.create({ requestId, language, status: 'listening', expiresAt: expiry() });
  let audioPath;
  try {
    if (audio) audioPath = await saveAudio(audio);
    await bus.publish(T.VOICE_RECEIVED, 'voice.command.received', tenantId, { commandId: String(cmd._id), audioPath, mimeType, text, mockTranscript, language, parentId }, requestId);
  } catch (e) {
    if (audioPath) await fs.rm(audioPath, { force: true });
    await VoiceCommand.updateOne({ _id: cmd._id }, { status: 'failed', error: 'voice_unavailable' });
    throw e; // BUS_UNAVAILABLE -> 503 VOICE_UNAVAILABLE; the rest of the API keeps working
  }
  return cmd;
}

async function setStatus(commandId, status, fields = {}, requestId) {
  const cmd = await VoiceCommand.findOneAndUpdate({ _id: commandId }, { $set: { status, ...fields } }, { new: true });
  if (cmd) await bus.publish(T.STATUS, 'command.status', currentTenant(), { commandId: String(cmd._id), status, command: view(cmd) }, requestId).catch(() => {});
  return cmd;
}

const view = (c) => ({
  id: String(c._id), status: c.status, language: c.language, transcript: c.transcript, english: c.english,
  summary: c.summary, clarification: c.clarification, results: c.results, error: c.error,
  expiresAt: c.expiresAt, createdAt: c.createdAt,
});

async function get(id) {
  const c = await VoiceCommand.findById(id);
  if (!c) throw new HttpError(404, 'NOT_FOUND', 'Command not found');
  return c;
}

function checkFresh(c) {
  if (c.expiresAt && c.expiresAt < new Date()) throw new HttpError(410, 'EXPIRED', 'This command expired. Please say it again.');
}

async function confirm(id, requestId) {
  const c = await get(id);
  if (c.status === 'ready') checkFresh(c);
  // atomic transition guards against double confirmation
  const upd = await VoiceCommand.findOneAndUpdate({ _id: id, status: 'ready', expiresAt: { $gt: new Date() } }, { $set: { status: 'executing' } }, { new: true });
  if (!upd) throw new HttpError(409, 'NOT_CONFIRMABLE', `Command is ${c.status}`);
  try {
    await bus.publish(T.CONFIRMED, 'command.confirmed', currentTenant(), { commandId: String(upd._id) }, requestId);
  } catch (e) {
    await VoiceCommand.updateOne({ _id: id }, { status: 'ready' }); // nothing ran; owner may retry
    throw e;
  }
  return upd;
}

async function cancel(id, requestId) {
  const c = await get(id);
  if (!['ready', 'needs_input'].includes(c.status)) throw new HttpError(409, 'NOT_CANCELLABLE', `Command is ${c.status}`);
  return setStatus(id, 'cancelled', {}, requestId);
}

// Owner picked a customer (or chose to add a new one) for an ambiguous / unknown name.
async function choose(id, { customerId, createNew }, requestId) {
  const c = await get(id);
  if (c.status !== 'needs_input' || !c.clarification || !['choose_customer', 'unknown_customer'].includes(c.clarification.kind)) throw new HttpError(409, 'NOT_CHOOSABLE', 'Nothing to choose');
  checkFresh(c);
  const { actionIndex, name, options } = c.clarification;
  const actions = c.interpretation.actions;
  if (createNew) actions[actionIndex].resolved = { createNew: true, name };
  else {
    const opt = options.find((o) => o.customerId === customerId);
    if (!opt) throw new HttpError(422, 'VALIDATION_ERROR', 'Not one of the offered customers');
    actions[actionIndex].resolved = { customerId: opt.customerId, name: opt.name };
  }
  return finalize(c, actions, requestId);
}

// Shared by pipeline and choose(): resolve customers, then either ask or become "ready".
async function finalize(c, actions, requestId, extra = {}) {
  const { actions: resolvedActions, clarification } = await resolveCustomers(actions.filter(Boolean));
  const interpretation = { ...(c.interpretation || {}), ...extra, actions: resolvedActions };
  if (clarification) {
    return setStatus(c._id, 'needs_input', { interpretation, clarification, expiresAt: expiry() }, requestId);
  }
  const summary = resolvedActions.map((a) => summarize(a, a.resolved));
  return setStatus(c._id, 'ready', { interpretation, clarification: null, summary, expiresAt: expiry() }, requestId);
}

// Expiry is handled per tenant by workers/sweeper.js (the tenant plugin refuses tenant-less queries).
module.exports = { submit, setStatus, view, get, confirm, cancel, choose, finalize, expiry, saveAudioForOnboarding: saveAudio };
