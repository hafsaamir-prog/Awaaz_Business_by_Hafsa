// End-to-end through the event flow (memory bus): say -> interpret -> confirm -> execute -> domain events.
const { setup, teardown, login, onboard, say, confirm, request } = require('./helpers');
const bus = require('../../src/events/bus');
const { Customer, AuditEntry } = require('../../src/models/tenant');
const { runWithTenant } = require('../../src/tenancy/context');

const tid = (s) => require('jsonwebtoken').decode(s.token).tenantId;
let app, owner;
beforeAll(async () => {
  app = await setup();
  if (!app) return;
  owner = await login(app, '0300-9000001');
  await onboard(app, owner);
  await say(app, owner, 'Add a new customer, Ahmed, phone number 0301-1111111');
  const [c] = (await request(app).get('/api/owner/commands').set(owner.auth)).body;
  await confirm(app, owner, c.id);
});
afterAll(teardown);
const it_ = (name, fn) => test(name, async () => { if (!app) return console.warn('SKIPPED (no MongoDB): ' + name); await fn(); });

const run = async (text) => {
  const c = await say(app, owner, text);
  expect(c.status).toBe('ready');
  return confirm(app, owner, c.id);
};

describe('mandatory confirmation', () => {
  it_('nothing runs before Confirm; Cancel discards it', async () => {
    const c = await say(app, owner, 'Add 10 packets of sugar at Rs. 150 each');
    expect(c.status).toBe('ready');
    expect(c.summary[0]).toMatchObject({ icon: '📦', product: 'sugar', quantity: 10 });
    const before = await runWithTenant({ tenantId: tid(owner), role: 'owner' }, async () => await require('../../src/models/tenant').Product.countDocuments({ name: 'sugar' }));
    expect(before).toBe(0); // the stock was NOT added just by speaking
    await request(app).post(`/api/owner/commands/${c.id}/cancel`).set(owner.auth).expect(200);
    await request(app).post(`/api/owner/commands/${c.id}/confirm`).set(owner.auth).expect(409);
  });

  it_('double confirm runs the action once', async () => {
    const c = await say(app, owner, 'Add 5 boxes of soap at Rs. 90 each');
    await request(app).post(`/api/owner/commands/${c.id}/confirm`).set(owner.auth).expect(202);
    await request(app).post(`/api/owner/commands/${c.id}/confirm`).set(owner.auth).expect(409);
    await bus.idle();
  });

  it_('pending commands expire', async () => {
    const c = await say(app, owner, 'Add 1 packet of salt');
    const { VoiceCommand } = require('../../src/models/tenant');
    await runWithTenant({ tenantId: tid(owner), role: 'owner' }, async () => await VoiceCommand.updateOne({ _id: c.id }, { expiresAt: new Date(Date.now() - 1000) }));
    await request(app).post(`/api/owner/commands/${c.id}/confirm`).set(owner.auth).expect(410);
  });
});

describe('invoices and payments', () => {
  it_('invoice gets a per-business number, line items, total, date and status', async () => {
    const r = await run('Send an invoice of Rs. 12,000 to Mr. Ahmed for the sewing machine he bought.');
    expect(r.status).toBe('done');
    expect(r.results[0].data).toMatchObject({ number: 'INV-0001', total: 12000, notified: true });
    const list = (await request(app).get('/api/owner/invoices').set(owner.auth)).body;
    expect(list[0]).toMatchObject({ number: 'INV-0001', total: 12000, status: 'unpaid', paid: 0 });
  });

  it_('payments update status: partly_paid then paid; overpayment is refused', async () => {
    let r = await run('Mr. Ahmed has paid Rs. 2,000 today.');
    expect(r.results[0].data.applied[0]).toMatchObject({ status: 'partly_paid', left: 10000 });
    r = await confirm(app, owner, (await say(app, owner, 'Mr. Ahmed has paid Rs. 50,000')).id);
    expect(r.status).toBe('failed');
    expect(r.results[0].message).toMatch(/more than/);
    r = await run('Mr. Ahmed has paid Rs. 10,000');
    expect(r.results[0].data.applied[0].status).toBe('paid');
  });

  it_('discount lowers the total; questions answer from business data', async () => {
    await run('Send an invoice of Rs. 3,000 to Ahmed for cloth');
    let r = await run('Give Ahmed Rs. 500 off his last bill, and tell me who my best customer is this month.');
    expect(r.results[0].data).toMatchObject({ discount: 500, newTotal: 2500 });
    expect(r.results[1].data.best.name).toBe('Ahmed');
    r = await run('How much did I sell today? Who still owes me money?');
    expect(r.results[0].data.sales).toBeGreaterThan(0);
    expect(r.results[1].data.customers[0]).toMatchObject({ name: 'Ahmed', due: 2500 });
  });

  it_('stock and price updates', async () => {
    await run('Add 50 packets of tea at Rs. 400 each.');
    const r = await run('How many tea do I have');
    expect(r.results[0].data.products[0]).toMatchObject({ name: 'tea', stock: 50, unitPrice: 400 });
  });
});

describe('failure handling: never guess', () => {
  it_('missing amount -> asks for it, then a spoken follow-up completes the SAME command flow', async () => {
    const c = await say(app, owner, 'Send an invoice to Ahmed for tea');
    expect(c.status).toBe('needs_input');
    expect(c.clarification).toMatchObject({ kind: 'missing', fields: [{ field: 'items.0.unitPrice' }] });
    const f = await say(app, owner, 'Rs. 1,200', { parentId: c.id });
    expect(f.status).toBe('ready');
    expect(f.summary[0].amount).toBe(1200);
  });

  it_('unsupported request is answered honestly and logged, nothing executes', async () => {
    const c = await say(app, owner, 'Order me a pizza');
    expect(c.status).toBe('unsupported');
    await request(app).post(`/api/owner/commands/${c.id}/confirm`).set(owner.auth).expect(409);
  });

  it_('unclear audio / empty transcript -> asks to repeat', async () => {
    const c = await say(app, owner, 'hmm   ', {});  // not understood at all
    expect(c.status).toBe('unsupported');
    const r = await request(app).post('/api/owner/commands/voice').set(owner.auth).field('language', 'ur').field('mockTranscript', '   ').expect(202);
    await bus.idle();
    const blank = (await request(app).get(`/api/owner/commands/${r.body.id}`).set(owner.auth)).body;
    expect(blank.status).toBe('needs_input');
    expect(blank.clarification).toEqual({ kind: 'repeat' });
  });
});

describe('ambiguous and unknown customers', () => {
  it_('two customers called Ahmed -> owner must choose; unknown -> offered to add', async () => {
    await run('Add a new customer, Ahmed, phone number 0302-2222222');
    let c = await say(app, owner, 'Remind Mr. Ahmed about his pending payment');
    expect(c.status).toBe('needs_input');
    expect(c.clarification.kind).toBe('choose_customer');
    expect(c.clarification.options).toHaveLength(2);
    c = (await request(app).post(`/api/owner/commands/${c.id}/choose`).set(owner.auth).send({ customerId: c.clarification.options[0].customerId }).expect(200)).body;
    expect(c.status).toBe('ready');

    c = await say(app, owner, 'Remind Mr. Zubair about his pending payment');
    expect(c.clarification.kind).toBe('unknown_customer');
    c = (await request(app).post(`/api/owner/commands/${c.id}/choose`).set(owner.auth).send({ createNew: true }).expect(200)).body;
    expect(c.status).toBe('ready'); // customer is created only after Confirm
    expect(await runWithTenant({ tenantId: tid(owner), role: 'owner' }, async () => await Customer.countDocuments({ name: 'Zubair' }))).toBe(0);
  });
});

describe('events', () => {
  it_('every event is audited with the tenant id and request id', async () => {
    const tenantId = tid(owner);
    const rows = await runWithTenant({ tenantId, role: 'owner' }, async () => await AuditEntry.find({ type: 'invoice.created' }).lean());
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].tenantId).toBe(tenantId);
    expect(rows[0].requestId).toBeTruthy();
  });

  it_('dashboard summary: first call is a miss/bypass, shape is stable', async () => {
    const r = await request(app).get('/api/owner/dashboard').set(owner.auth).expect(200);
    expect(r.body).toHaveProperty('todaySales');
    expect(r.body).toHaveProperty('pendingDues');
    expect(['hit', 'miss', 'bypass']).toContain(r.headers['x-cache']);
  });
});
