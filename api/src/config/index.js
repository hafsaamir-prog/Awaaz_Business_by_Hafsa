// All configuration comes from environment variables (twelve-factor). No secrets in code.
require('dotenv').config({ quiet: true });

const env = process.env;
const isTest = env.NODE_ENV === 'test';

function required(name, devDefault) {
  const v = env[name];
  if (v) return v;
  if (env.NODE_ENV === 'production') throw new Error(`Missing required env var ${name}`);
  return devDefault;
}

module.exports = {
  env: env.NODE_ENV || 'development',
  isTest,
  port: Number(env.PORT || 4000),
  mongoUri: env.MONGO_URI || 'mongodb://127.0.0.1:27017/awaaz',
  redisUrl: env.REDIS_URL || 'redis://127.0.0.1:6379',
  kafkaBrokers: (env.KAFKA_BROKERS || '127.0.0.1:9092').split(','),
  // "kafka" or "memory". Memory bus runs every consumer inside the API process (tests, no-Docker demos).
  eventBus: env.EVENT_BUS || (isTest ? 'memory' : 'kafka'),
  aiServiceUrl: env.AI_SERVICE_URL || 'http://127.0.0.1:8000',
  // "mock" uses the rule-based interpreter and accepts text injection; "real" calls the Python models.
  aiMode: env.AI_MODE || 'mock',
  jwtAccessSecret: required('JWT_ACCESS_SECRET', 'dev-access-secret-change-me'),
  jwtRefreshSecret: required('JWT_REFRESH_SECRET', 'dev-refresh-secret-change-me'),
  accessTtl: env.ACCESS_TTL || '15m',
  refreshTtl: env.REFRESH_TTL || '7d',
  otp: {
    ttlSec: Number(env.OTP_TTL_SEC || 300),
    maxAttempts: Number(env.OTP_MAX_ATTEMPTS || 5),
    requestsPerHour: Number(env.OTP_REQUESTS_PER_HOUR || 5),
    provider: env.OTP_PROVIDER || 'console', // swap for a real SMS provider later
  },
  corsOrigins: (env.CORS_ORIGINS || 'http://localhost:3001').split(','),
  audio: {
    dir: env.AUDIO_DIR || './tmp-audio',
    maxBytes: Number(env.AUDIO_MAX_BYTES || 2 * 1024 * 1024),
    maxSeconds: Number(env.AUDIO_MAX_SECONDS || 30),
    allowedMime: ['audio/webm', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp4'],
  },
  pendingTtlSec: Number(env.PENDING_TTL_SEC || 300),
  cacheTtlSec: Number(env.CACHE_TTL_SEC || 60),
  languages: ['ur', 'pa', 'ps', 'sd', 'skr'], // Balochi (bal) left out: no usable open STT model, see report
};
