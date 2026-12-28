import { defineConfig } from '@playwright/test';
import os from 'node:os';
import path from 'node:path';

// cross-platform temp file (the spec reads the same path)
const OTP_FILE = path.join(os.tmpdir(), 'awaaz-e2e-otp.json');

// Starts the API (memory event bus + mock AI, so no Kafka/GPU) and the built web app, then runs the browser test.
// Needs MongoDB:  docker compose up -d mongo   (or set E2E_MONGO_URI)
const mongo = process.env.E2E_MONGO_URI || 'mongodb://127.0.0.1:27017/awaaz_e2e';
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  workers: 1,
  use: {
    baseURL: 'http://localhost:3001',
    permissions: ['microphone'],
    launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'node ../api/src/server.js',
      url: 'http://localhost:4000/health',
      reuseExistingServer: false,
      env: { NODE_ENV: 'development', PORT: '4000', MONGO_URI: mongo, EVENT_BUS: 'memory', AI_MODE: 'mock', OTP_PROVIDER: 'file', OTP_FILE, JWT_ACCESS_SECRET: 'e2e-access', JWT_REFRESH_SECRET: 'e2e-refresh', LOG_LEVEL: 'warn' },
    },
    {
      command: 'npm run build && npm run start',
      url: 'http://localhost:3001',
      reuseExistingServer: false,
      timeout: 240_000,
      env: { NEXT_PUBLIC_API_URL: 'http://localhost:4000', NEXT_PUBLIC_ENABLE_MOCK: '1', NEXT_PUBLIC_MOCK_TRANSCRIPT: '1', NEXT_PUBLIC_BUSINESS_NAME: 'Riaz Traders' },
    },
  ],
});
