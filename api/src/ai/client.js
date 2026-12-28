// Stages (a)-(c) of the pipeline: speech-to-text, translation, understanding. Stage (d), strict schema
// validation, happens in the worker via actions/schemas.js - model output is never trusted.
const fs = require('node:fs');
const config = require('../config');
const mock = require('./mockInterpreter');

class AiUnavailableError extends Error { constructor(m) { super(m); this.code = 'AI_UNAVAILABLE'; } }

/**
 * input: { audioPath?, text?, language, context?, mockTranscript? }
 * returns { transcript, english, confidence (speech), raw (model JSON), timings }
 */
async function run(input) {
  if (config.aiMode === 'mock') return runMock(input);
  const form = new FormData();
  form.set('language', input.language);
  if (input.context) form.set('context', JSON.stringify(input.context));
  let path = '/process-text';
  if (input.audioPath) {
    form.set('audio', new Blob([fs.readFileSync(input.audioPath)]), 'audio.webm');
    path = '/process';
  } else form.set('text', input.text);
  let res;
  try { res = await fetch(config.aiServiceUrl + path, { method: 'POST', body: form, signal: AbortSignal.timeout(120_000) }); }
  catch (e) { throw new AiUnavailableError(`AI service unreachable: ${e.message}`); }
  if (!res.ok) throw new AiUnavailableError(`AI service error ${res.status}`);
  return res.json();
}

// Mock: the "transcript" is text injected by tests / the demo endpoint; English text passes through.
async function runMock({ text, mockTranscript, language, context }) {
  const transcript = (text ?? mockTranscript ?? '').trim();
  const t0 = Date.now();
  if (!transcript) return { transcript: '', english: '', confidence: 0, raw: { actions: [], unsupported: [], confidence: 0 }, timings: {} };
  const raw = mock.interpret(transcript, context);
  return { transcript, english: transcript, confidence: 0.95, raw, timings: { total_ms: Date.now() - t0 }, language };
}

// Speech-to-text only (onboarding: the business name is spoken, never typed).
async function transcribe({ audioPath, language, mockText }) {
  if (config.aiMode === 'mock') return { text: (mockText || '').trim(), confidence: mockText ? 0.95 : 0 };
  const form = new FormData();
  form.set('language', language);
  form.set('audio', new Blob([fs.readFileSync(audioPath)]), 'audio.webm');
  let res;
  try { res = await fetch(`${config.aiServiceUrl}/transcribe`, { method: 'POST', body: form, signal: AbortSignal.timeout(60_000) }); }
  catch (e) { throw new AiUnavailableError(`AI service unreachable: ${e.message}`); }
  if (!res.ok) throw new AiUnavailableError(`AI service error ${res.status}`);
  return res.json();
}

module.exports = { run, transcribe, AiUnavailableError };
