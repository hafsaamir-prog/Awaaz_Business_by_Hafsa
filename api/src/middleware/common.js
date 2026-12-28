const crypto = require('node:crypto');
const { ZodError } = require('zod');
const logger = require('../utils/logger');

// New request id for every request (a client-sent id is never trusted into logs). It follows the request
// into Kafka event envelopes (requestId) and back into the pipeline logs.
function requestId(req, res, next) {
  req.id = crypto.randomUUID();
  res.set('X-Request-Id', req.id);
  next();
}

class HttpError extends Error {
  constructor(status, code, message, extra) { super(message); this.status = status; this.code = code; this.extra = extra; }
}

// Validate body/query with a zod schema; replaces the value with the parsed (stripped, typed) result.
const validate = (schema, where = 'body') => (req, res, next) => {
  const r = schema.safeParse(req[where]);
  if (!r.success) return next(new HttpError(422, 'VALIDATION_ERROR', 'Invalid input', r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))));
  if (where === 'query') req.validQuery = r.data; else req[where] = r.data;
  next();
};

const notFound = (req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: { code: 'TOO_LARGE', message: 'Request too large' } });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'BAD_JSON', message: 'Malformed JSON' } });
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: { code: 'AUDIO_TOO_LARGE', message: 'Audio file too large' } });
  if (err instanceof ZodError) return res.status(422).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid input' } });
  if (err.code === 'BUS_UNAVAILABLE') return res.status(503).json({ error: { code: 'VOICE_UNAVAILABLE', message: 'Voice commands are temporarily unavailable. Everything else still works.' } });
  if (err.status && err.code) return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.extra } });
  logger.error({ err: err.message, stack: err.stack, requestId: req.id }, 'unhandled error');
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong', requestId: req.id } });
}

module.exports = { requestId, HttpError, validate, notFound, errorHandler };
