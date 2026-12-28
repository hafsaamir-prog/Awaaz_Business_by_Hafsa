const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const pinoHttp = require('pino-http');
const config = require('./config');
const logger = require('./utils/logger');
const { requestId, notFound, errorHandler } = require('./middleware/common');

async function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(requestId);
  app.use(pinoHttp({
    logger, genReqId: (req) => req.id,
    // log method + path only: no query strings (may hold phones), no bodies, no auth header
    serializers: { req: (r) => ({ id: r.id, method: r.method, url: String(r.url).split('?')[0] }), res: (r) => ({ statusCode: r.statusCode }) },
  }));
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }, crossOriginResourcePolicy: { policy: 'same-site' } }));
  const codespaceOrigin = process.env.CODESPACE_NAME
    ? `https://${process.env.CODESPACE_NAME}-3001.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN || 'app.github.dev'}`
    : null;
  const allowedOrigins = Array.isArray(config.corsOrigins) ? [...config.corsOrigins] : [config.corsOrigins].filter(Boolean);
  if (codespaceOrigin && !allowedOrigins.includes(codespaceOrigin)) allowedOrigins.push(codespaceOrigin);
  app.use(cors({ origin: allowedOrigins, credentials: true, methods: ['GET', 'POST', 'PATCH', 'DELETE'], allowedHeaders: ['Content-Type', 'Authorization'], maxAge: 600 }));
  app.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: config.isTest ? 100000 : 600, standardHeaders: true, legacyHeaders: false, message: { error: { code: 'RATE_LIMITED', message: 'Too many requests' } } }));
  app.use(express.json({ limit: '50kb' }));
  app.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  app.get('/health', (req, res) => res.json({ status: 'ok', uptimeSec: Math.round(process.uptime()), aiMode: config.aiMode, bus: require('./events/bus').backendName() }));

  // Auth routes are public; EVERYTHING else under /api requires a verified token (see routes/*.js requireAuth).
  app.use('/api/auth', require('./routes/auth'));
  app.use('/api/owner', require('./routes/owner'));
  app.use('/api/customer', require('./routes/customer'));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = createApp;
