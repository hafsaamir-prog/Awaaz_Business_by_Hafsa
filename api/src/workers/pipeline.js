// Consumer group "pipeline-worker": voice.command.received -> AI stages -> validation -> command.interpreted
const fs = require('node:fs/promises');
const bus = require('../events/bus');
const T = require('../events/topics');
const logger = require('../utils/logger');
const ai = require('../ai/client');
const { VoiceCommand } = require('../models/tenant');
const { validateInterpretation } = require('../actions/schemas');
const commands = require('../services/commands');

// Whisper "small" on regional languages (ur/pa/ps/sd/skr) frequently scores 0.25-0.38 on valid speech;
// empty transcripts and near-zero silence are still caught and asked to repeat.
const MIN_STT = Number(process.env.MIN_STT_CONFIDENCE || 0.2);
const MIN_UNDERSTANDING = Number(process.env.MIN_UNDERSTANDING_CONFIDENCE || 0.4);

async function handle(event) {
  const { commandId, audioPath, mimeType, text, mockTranscript, language, parentId, requestId } = event;
  const log = logger.child({ requestId, commandId, group: T.GROUPS.PIPELINE });
  try {
    await commands.setStatus(commandId, 'understanding', {}, requestId);

    // follow-up answer to a "missing detail" question: pass the earlier draft as context
    let previous;
    if (parentId) {
      const parent = await VoiceCommand.findById(parentId);
      if (parent?.clarification?.kind === 'missing') previous = { actions: parent.interpretation.actions, missing: parent.clarification.fields };
    }

    let out;
    try { out = await ai.run({ audioPath, mimeType, text, mockTranscript, language, context: previous ? { previous } : undefined }); }
    catch (e) {
      if (e instanceof ai.AiAudioError) {
        log.warn({ err: e.message, code: e.code }, 'ai rejected audio');
        return commands.setStatus(commandId, 'failed', { error: e.code }, requestId);
      }
      if (e.code !== 'AI_UNAVAILABLE') throw e;
      log.error({ err: e.message }, 'ai unavailable');
      return commands.setStatus(commandId, 'failed', { error: 'ai_unavailable' }, requestId);
    }
    const base = { transcript: out.transcript, english: out.english, confidence: out.confidence };
    const cmd = await VoiceCommand.findById(commandId);

    // STT succeeded but translation/LLM timed out on slow CPU: keep transcript visible on screen
    if (out.error === 'llm_timeout') {
      log.warn({ transcriptLen: out.transcript?.length || 0 }, 'llm timeout after successful stt');
      return commands.setStatus(commandId, 'failed', { ...base, error: 'ai_unavailable' }, requestId);
    }

    // (1) unclear audio / low confidence -> ask to repeat, never guess
    if (!out.transcript || out.confidence < MIN_STT) {
      return commands.setStatus(commandId, 'needs_input', { ...base, clarification: { kind: 'repeat' }, expiresAt: commands.expiry() }, requestId);
    }

    // (2) stage (d): strict schema validation of the model output
    const v = validateInterpretation(out.raw);
    log.info({ actions: v.actions.map((a) => a.type), missing: v.missing.length, unsupported: v.unsupported.length, conf: v.confidence }, 'interpreted');
    if (!v.ok || v.invalid.length || (v.actions.length && v.confidence < MIN_UNDERSTANDING)) {
      return commands.setStatus(commandId, 'needs_input', { ...base, clarification: { kind: 'repeat' }, expiresAt: commands.expiry() }, requestId);
    }

    // (3) nothing doable: answer honestly and log, never guess
    if (!v.actions.length) {
      log.warn({ unsupported: v.unsupported.length }, 'unsupported request');
      return commands.setStatus(commandId, 'unsupported', { ...base, interpretation: { actions: [], unsupported: v.unsupported }, error: 'unsupported' }, requestId);
    }

    // (4) missing details -> ask the owner (by voice) for exactly those details
    const store = { ...base, interpretation: { actions: v.actions, unsupported: v.unsupported } };
    if (v.missing.length) {
      return commands.setStatus(commandId, 'needs_input', { ...store, clarification: { kind: 'missing', fields: v.missing, actions: v.actions.map((a) => a.type) }, expiresAt: commands.expiry() }, requestId);
    }

    // (5) resolve customer names (ask to choose / add), else ready for confirmation
    await VoiceCommand.updateOne({ _id: commandId }, { $set: store });
    const fresh = await VoiceCommand.findById(commandId);
    const done = await commands.finalize(fresh, v.actions, requestId, { unsupported: v.unsupported });
    await bus.publish(T.INTERPRETED, 'command.interpreted', event.tenantId, { commandId, status: done.status }, requestId);
  } finally {
    // retention policy: raw audio is deleted as soon as processing ends (success or failure)
    if (audioPath) await fs.rm(audioPath, { force: true }).catch(() => {});
  }
}

const start = () => bus.subscribe(T.GROUPS.PIPELINE, [T.VOICE_RECEIVED], handle);
module.exports = { start, handle };
