// Integration-test helpers. Needs a MongoDB: set TEST_MONGO_URI (e.g. docker compose up -d mongo ->
// mongodb://127.0.0.1:27017/awaaz_test) or let mongodb-memory-server download one.
const mongoose = require('mongoose');
const request = require('supertest');
const createApp = require('../../src/app');
const bus = require('../../src/events/bus');
const { startConsumers } = require('../../src/bootstrap');

let mem;
async function connect() {
  let uri = process.env.TEST_MONGO_URI;
  if (!uri) {
    try {
      const { MongoMemoryServer } = require('mongodb-memory-server');
      mem = await MongoMemoryServer.create();
      uri = mem.getUri('awaaz_test');
    } catch (e) { return false; }
  }
  await mongoose.connect(uri);
  await mongoose.connection.dropDatabase();
  await mongoose.syncIndexes();
  return true;
}

async function setup() {
  const ok = await connect();
  if (!ok) return null;
  const app = await createApp();
  await startConsumers();
  return app;
}

async function teardown() {
  await bus.idle();
  await bus.close();
  await mongoose.disconnect();
  if (mem) await mem.stop();
}

// Log in through the real OTP flow. The console provider prints the code; we capture it from console.log.
async function login(app, phone, role = 'owner') {
  let code;
  const spy = jest.spyOn(console, 'log').mockImplementation((m) => { const x = /-> (\d{6})/.exec(String(m)); if (x) code = x[1]; });
  await request(app).post('/api/auth/otp/request').send({ phone, role }).expect(200);
  spy.mockRestore();
  const r = await request(app).post('/api/auth/otp/verify').send({ phone, role, code }).expect(200);
  return { token: r.body.accessToken, refresh: r.body.refreshToken, user: r.body.user, auth: { Authorization: `Bearer ${r.body.accessToken}` } };
}

async function onboard(app, session, name = 'Riaz Traders', language = 'pa') {
  return request(app).post('/api/owner/onboarding').set(session.auth).field('language', language).field('mockText', name).expect(200);
}

// Say something (text injection), wait for the pipeline, return the command.
async function say(app, session, text, extra = {}) {
  const r = await request(app).post('/api/owner/commands/text').set(session.auth).send({ text, language: 'pa', ...extra }).expect(202);
  await bus.idle();
  return (await request(app).get(`/api/owner/commands/${r.body.id}`).set(session.auth).expect(200)).body;
}

async function confirm(app, session, id) {
  await request(app).post(`/api/owner/commands/${id}/confirm`).set(session.auth).expect(202);
  await bus.idle();
  return (await request(app).get(`/api/owner/commands/${id}`).set(session.auth).expect(200)).body;
}

module.exports = { setup, teardown, login, onboard, say, confirm, request };
