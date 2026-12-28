const pino = require('pino');
const config = require('../config');

// Mask phone numbers anywhere they appear in log strings: keep country/operator prefix and last 2 digits.
const PHONE_RE = /(\+?\d{2,4})[\s-]?(\d{3})[\s-]?(\d{4,7})/g;
const maskPhone = (s) => String(s).replace(PHONE_RE, (_, a, b, c) => `${a}***${c.slice(-2)}`);

const logger = pino({
  level: config.isTest ? 'silent' : process.env.LOG_LEVEL || 'info',
  redact: { paths: ['req.headers.authorization', 'req.headers.cookie', '*.phone', '*.code', '*.otp', '*.transcript', '*.audio'], censor: '[redacted]' },
  hooks: {
    logMethod(args, method) {
      // mask phone numbers inside message strings
      args = args.map((a) => (typeof a === 'string' ? maskPhone(a) : a));
      return method.apply(this, args);
    },
  },
  transport: !config.isTest && config.env === 'development' ? { target: 'pino-pretty' } : undefined,
});

module.exports = logger;
module.exports.maskPhone = maskPhone;
