// Stages (a)-(c) of the pipeline: speech-to-text, translation, understanding. Stage (d), strict schema
// validation, happens in the worker via actions/schemas.js - model output is never trusted.
const fs = require('node:fs');
const config = require('../config');
const mock = require('./mockInterpreter');

class AiUnavailableError extends Error {
  constructor(m, status, detail) { super(m); this.code = 'AI_UNAVAILABLE'; this.status = status; this.detail = detail; }
}

class AiAudioError extends Error {
  constructor(m, status, errorCode) { super(m); this.code = errorCode || 'AI_AUDIO_ERROR'; this.status = status; }
}

const AI_TIMEOUT_RUN_MS = Number(process.env.AI_TIMEOUT_MS || 180_000);
const AI_TIMEOUT_TRANSCRIBE_MS = Number(process.env.AI_TRANSCRIBE_TIMEOUT_MS || 120_000);

function audioMeta(buf, mimeType) {
  const base = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (base === 'audio/ogg' || (buf?.length >= 4 && buf.subarray(0, 4).toString() === 'OggS')) return { ext: 'ogg', type: 'audio/ogg' };
  if (base === 'audio/mp4' || base === 'audio/m4a' || (buf?.length >= 8 && buf.subarray(4, 8).toString() === 'ftyp')) return { ext: 'm4a', type: 'audio/mp4' };
  if (base === 'audio/wav' || base === 'audio/x-wav' || (buf?.length >= 12 && buf.subarray(0, 4).toString() === 'RIFF')) return { ext: 'wav', type: 'audio/wav' };
  if (base === 'audio/mpeg' || base === 'audio/mp3' || (buf?.length >= 3 && buf.subarray(0, 3).toString() === 'ID3')) return { ext: 'mp3', type: 'audio/mpeg' };
  return { ext: 'webm', type: base || 'audio/webm' };
}

async function readErrorDetail(res) {
  try {
    const data = await res.json();
    return data?.detail || data?.error?.message || '';
  } catch {
    return '';
  }
}

async function handleAiResponse(res) {
  if (res.ok) return res.json();
  const detail = await readErrorDetail(res);
  const msg = detail ? `AI service error ${res.status}: ${detail}` : `AI service error ${res.status}`;
  if (res.status === 413) throw new AiAudioError(msg, 413, 'audio_too_long');
  if (res.status === 415) throw new AiAudioError(msg, 415, 'not_audio');
  if (res.status === 422) throw new AiAudioError(msg, 422, 'unsupported_language');
  throw new AiUnavailableError(msg, res.status, detail);
}

/**
 * input: { audioPath?, mimeType?, text?, language, context?, mockTranscript? }
 * returns { transcript, english, confidence (speech), raw (model JSON), timings }
 */
async function run(input) {
  if (config.aiMode === 'mock') return runMock(input);
  const form = new FormData();
  form.set('language', input.language);
  if (input.context) form.set('context', JSON.stringify(input.context));
  let path = '/process-text';
  if (input.audioPath) {
    const buf = fs.readFileSync(input.audioPath);
    const meta = audioMeta(buf, input.mimeType);
    form.set('audio', new Blob([buf], { type: meta.type }), `audio.${meta.ext}`);
    path = '/process';
  } else form.set('text', input.text);
  let res;
  try { res = await fetch(config.aiServiceUrl + path, { method: 'POST', body: form, signal: AbortSignal.timeout(AI_TIMEOUT_RUN_MS) }); }
  catch (e) { throw new AiUnavailableError(`AI service unreachable: ${e.message}`); }
  return handleAiResponse(res);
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
async function transcribe({ audioPath, mimeType, language, mockText }) {
  if (config.aiMode === 'mock') return { text: (mockText || '').trim(), confidence: mockText ? 0.95 : 0 };
  const buf = fs.readFileSync(audioPath);
  const meta = audioMeta(buf, mimeType);
  const form = new FormData();
  form.set('language', language);
  form.set('audio', new Blob([buf], { type: meta.type }), `audio.${meta.ext}`);
  let res;
  try { res = await fetch(`${config.aiServiceUrl}/transcribe`, { method: 'POST', body: form, signal: AbortSignal.timeout(AI_TIMEOUT_TRANSCRIBE_MS) }); }
  catch (e) { throw new AiUnavailableError(`AI service unreachable: ${e.message}`); }
  return handleAiResponse(res);
}

module.exports = { run, transcribe, AiUnavailableError, AiAudioError };
