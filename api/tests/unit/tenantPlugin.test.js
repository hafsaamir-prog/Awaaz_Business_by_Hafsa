// Pure unit tests: no database needed. bufferCommands is off, so a query fails at execution time AFTER
// the pre-hooks ran; we assert on what the hooks did (or refused to do).
const mongoose = require('mongoose');
mongoose.set('bufferCommands', false);
const { Invoice, Notification, Product } = require('../../src/models/tenant');
const { runWithTenant } = require('../../src/tenancy/context');

const attempt = async (q) => { try { await q.exec(); } catch (e) { return e; } };

describe('tenant plugin (single enforcement point, fail closed)', () => {
  test('query without tenant context is refused', async () => {
    const e = await attempt(Invoice.find());
    expect(e.message).toMatch(/No tenant context/);
  });

  test('aggregate without tenant context is refused', async () => {
    const e = await attempt(Invoice.aggregate([{ $match: {} }]));
    expect(e.message).toMatch(/No tenant context/);
  });

  test('owner queries are filtered by the tenant from context', async () => {
    const q = Invoice.find({ status: 'paid' });
    await runWithTenant({ tenantId: 'A', role: 'owner' }, () => attempt(q));
    expect(q.getFilter()).toMatchObject({ tenantId: 'A', status: 'paid' });
  });

  test('aggregate gets the tenant $match as the first stage', async () => {
    const agg = Invoice.aggregate([{ $group: { _id: null, n: { $sum: 1 } } }]);
    await runWithTenant({ tenantId: 'A', role: 'owner' }, () => attempt(agg));
    expect(agg.pipeline()[0]).toEqual({ $match: { tenantId: 'A' } });
  });

  test('writes are stamped with the tenant and cross-tenant writes are refused', async () => {
    const doc = new Product({ name: 'tea' });
    await runWithTenant({ tenantId: 'A', role: 'owner' }, () => doc.validate());
    expect(doc.tenantId).toBe('A');
    const evil = new Product({ name: 'x', tenantId: 'B' });
    await expect(runWithTenant({ tenantId: 'A', role: 'owner' }, () => evil.validate())).rejects.toThrow(/Cross-tenant/);
  });

  test('customers are scoped by their verified phone, and only on customer-visible collections', async () => {
    const q = Invoice.find();
    await runWithTenant({ role: 'customer', phone: '+923001234567' }, () => attempt(q));
    expect(q.getFilter()).toEqual({ customerPhone: '+923001234567' });
    const e = await runWithTenant({ role: 'customer', phone: '+923001234567' }, () => attempt(Product.find()));
    expect(e.message).toMatch(/cannot access/);
  });

  test('customers can never write', async () => {
    const n = new Notification({ customerPhone: '+923001234567', kind: 'invoice' });
    await expect(runWithTenant({ role: 'customer', phone: '+923001234567' }, () => n.validate())).rejects.toThrow(/cannot write/);
  });
});
