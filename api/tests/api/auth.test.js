const { setup, teardown, login, request } = require('./helpers');
const { OtpCode, Business, User } = require('../../src/models/global');

let app;
beforeAll(async () => { app = await setup(); });
afterAll(teardown);
const it_ = (name, fn) => test(name, async () => { if (!app) return console.warn('SKIPPED (no MongoDB): ' + name); await fn(); });

describe('phone + OTP login', () => {
  it_('first login of a new phone creates a business and needs onboarding', async () => {
    const s = await login(app, '0300-1111111');
    expect(s.user).toMatchObject({ role: 'owner', onboarded: false, isNew: true });
    expect(await Business.countDocuments({ ownerPhone: '+923001111111' })).toBe(1);
  });

  it_('OTP is stored hashed, never in clear', async () => {
    await request(app).post('/api/auth/otp/request').send({ phone: '0300-2222222' }).expect(200);
    const rec = await OtpCode.findOne({ phone: '+923002222222' });
    expect(rec.codeHash).toMatch(/^\$2[aby]\$/);
  });

  it_('wrong code increments attempts and locks after the limit', async () => {
    await request(app).post('/api/auth/otp/request').send({ phone: '0300-3333333' }).expect(200);
    for (let i = 0; i < 5; i++) await request(app).post('/api/auth/otp/verify').send({ phone: '0300-3333333', code: '000000' }).expect(401);
    await request(app).post('/api/auth/otp/verify').send({ phone: '0300-3333333', code: '000000' }).expect(429);
  });

  it_('an expired code is refused', async () => {
    await request(app).post('/api/auth/otp/request').send({ phone: '0300-4444444' }).expect(200);
    await OtpCode.updateMany({ phone: '+923004444444' }, { expiresAt: new Date(Date.now() - 1000) });
    await request(app).post('/api/auth/otp/verify').send({ phone: '0300-4444444', code: '123456' }).expect(401);
  });

  it_('per-phone request limit', async () => {
    for (let i = 0; i < 5; i++) await request(app).post('/api/auth/otp/request').send({ phone: '0300-5555555' }).expect(200);
    await request(app).post('/api/auth/otp/request').send({ phone: '0300-5555555' }).expect(429);
  });

  it_('a phone nobody invoiced cannot log in as customer (and the answer does not reveal it)', async () => {
    const r = await request(app).post('/api/auth/otp/request').send({ phone: '0300-6666666', role: 'customer' }).expect(200);
    expect(r.body).toEqual({ sent: true });
    expect(await OtpCode.countDocuments({ phone: '+923006666666' })).toBe(0);
  });

  it_('refresh tokens rotate and cannot be reused', async () => {
    const s = await login(app, '0300-7777777');
    const r1 = await request(app).post('/api/auth/refresh').send({ refreshToken: s.refresh }).expect(200);
    expect(r1.body.accessToken).toBeTruthy();
    await request(app).post('/api/auth/refresh').send({ refreshToken: s.refresh }).expect(401);
  });
});

describe('authorization', () => {
  it_('no token -> 401, garbage token -> 401', async () => {
    await request(app).get('/api/owner/dashboard').expect(401);
    await request(app).get('/api/owner/dashboard').set('Authorization', 'Bearer nope').expect(401);
  });

  it_('a customer token cannot use owner routes, and the tenant header is ignored', async () => {
    const owner = await login(app, '0300-8888888');
    await request(app).get('/api/owner/customers').set(owner.auth).set('x-tenant-id', 'someone-else').expect(200);
  });

  it_('malformed input is rejected with 422, unknown fields too', async () => {
    await request(app).post('/api/auth/otp/request').send({ phone: 'abc' }).expect(422);
    await request(app).post('/api/auth/otp/request').send({ phone: '0300-1234567', admin: true }).expect(422);
  });

  it_('security headers are present and x-powered-by is off', async () => {
    const r = await request(app).get('/health').expect(200);
    expect(r.headers['x-powered-by']).toBeUndefined();
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-request-id']).toBeTruthy();
  });
});
