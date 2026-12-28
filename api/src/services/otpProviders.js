// OTP delivery sits behind a tiny interface: { send(phone, code) -> Promise }.
// Plug a real SMS gateway in by adding a provider here and setting OTP_PROVIDER.
const config = require('../config');
const { maskPhone } = require('../utils/logger');

const providers = {
  // Development only: print the code to the server console. Never used in production.
  console: {
    async send(phone, code) {
      if (config.env === 'production') throw new Error('Console OTP provider is disabled in production');
      // eslint-disable-next-line no-console
      console.log(`\n[DEV OTP] ${maskPhone(phone)} -> ${code}  (valid ${config.otp.ttlSec}s)\n`);
    },
  },
  // End-to-end tests only: writes the latest code to a file the Playwright test reads. Disabled in production.
  file: {
    async send(phone, code) {
      if (config.env === 'production') throw new Error('File OTP provider is disabled in production');
      require('node:fs').writeFileSync(process.env.OTP_FILE || './.last-otp.json', JSON.stringify({ phone, code }));
    },
  },
  // Example shape of a real provider (not implemented on purpose; no real SMS is sent in this project):
  // sms: { async send(phone, code) { await fetch(process.env.SMS_GATEWAY_URL, { ... }); } },
};

function getProvider() {
  const p = providers[config.otp.provider];
  if (!p) throw new Error(`Unknown OTP provider: ${config.otp.provider}`);
  return p;
}

module.exports = { getProvider, providers };
