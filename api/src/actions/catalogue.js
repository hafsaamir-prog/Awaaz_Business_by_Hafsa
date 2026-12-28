// Executors for the action catalogue. They run ONLY inside the executor consumer, after:
//   schema validation -> customer resolution -> owner confirmation -> command.confirmed event.
// Each executor runs inside a tenant context (ALS) so every query is scoped automatically.
const { Customer, Product, Counter, Invoice, Payment, Reminder } = require('../models/tenant');
const { Business } = require('../models/global');
const { currentTenant } = require('../tenancy/context');
const { startOfPeriod } = require('../utils/dates');

const total = (items) => items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
const statusOf = (inv) => (inv.paid <= 0 ? 'unpaid' : inv.paid >= inv.total ? 'paid' : 'partly_paid');
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

class ActionError extends Error {}

async function business() {
  return Business.findById(currentTenant()).lean();
}

async function customerOf(params, resolved) {
  const c = resolved?.customerId ? await Customer.findById(resolved.customerId) : null;
  if (!c) throw new ActionError('Customer not found');
  return c;
}

async function nextInvoiceNumber() {
  const c = await Counter.findOneAndUpdate({ key: 'invoice' }, { $inc: { seq: 1 } }, { upsert: true, new: true });
  return `INV-${String(c.seq).padStart(4, '0')}`;
}

async function pickInvoice(customer, number, { onlyOpen }) {
  if (number) {
    const inv = await Invoice.findOne({ number: number.toUpperCase(), customerId: customer._id });
    if (!inv) throw new ActionError(`Invoice ${number} not found for ${customer.name}`);
    return inv;
  }
  const q = { customerId: customer._id, ...(onlyOpen ? { status: { $ne: 'paid' } } : {}) };
  const inv = await Invoice.findOne(q).sort({ date: -1 });
  if (!inv) throw new ActionError(`No ${onlyOpen ? 'unpaid ' : ''}invoice for ${customer.name}`);
  return inv;
}

const EXECUTORS = {
  async create_invoice({ params, resolved }) {
    const customer = await customerOf(params, resolved);
    const biz = await business();
    const number = await nextInvoiceNumber();
    const inv = await Invoice.create({
      number, customerId: customer._id, customerName: customer.name, customerPhone: customer.phone,
      businessName: biz.name, items: params.items, total: total(params.items),
    });
    // decrement stock when the product is tracked and enough stock exists (otherwise leave stock alone)
    const stockNotes = [];
    for (const it of params.items) {
      const p = await Product.findOne({ name: new RegExp(`^${escapeRe(it.name)}$`, 'i') });
      if (!p) continue;
      if (p.stock >= it.quantity) { p.stock -= it.quantity; await p.save(); } else stockNotes.push(`${p.name}: only ${p.stock} in stock`);
    }
    return {
      data: { number, total: inv.total, customer: customer.name, notified: !!customer.phone, stockNotes },
      events: [{ type: 'invoice.created', payload: { invoiceId: String(inv._id), number, total: inv.total, customerName: customer.name, customerPhone: customer.phone, businessName: biz.name } }],
    };
  },

  async record_payment({ params, resolved }) {
    const customer = await customerOf(params, resolved);
    const biz = await business();
    const invoices = params.invoiceNumber
      ? [await pickInvoice(customer, params.invoiceNumber, { onlyOpen: true })]
      : await Invoice.find({ customerId: customer._id, status: { $ne: 'paid' } }).sort({ date: 1 });
    if (!invoices.length) throw new ActionError(`${customer.name} has no unpaid invoices`);
    const due = invoices.reduce((s, i) => s + (i.total - i.paid), 0);
    if (params.amount > due) throw new ActionError(`Payment ${params.amount} is more than the ${due} due. Nothing was recorded.`);
    let remaining = params.amount;
    const applied = [];
    for (const inv of invoices) {
      if (remaining <= 0) break;
      const pay = Math.min(remaining, inv.total - inv.paid);
      inv.paid += pay; inv.status = statusOf(inv); await inv.save();
      await Payment.create({ invoiceId: inv._id, invoiceNumber: inv.number, customerId: customer._id, customerName: customer.name, customerPhone: customer.phone, businessName: biz.name, amount: pay });
      applied.push({ number: inv.number, paid: pay, status: inv.status, left: inv.total - inv.paid });
      remaining -= pay;
    }
    return {
      data: { customer: customer.name, amount: params.amount, applied, notified: !!customer.phone },
      events: applied.map((a) => ({ type: 'payment.recorded', payload: { ...a, amount: a.paid, customerName: customer.name, customerPhone: customer.phone, businessName: biz.name } })),
    };
  },

  async add_stock({ params }) {
    const set = params.unitPrice ? { unitPrice: params.unitPrice } : {};
    const p = await Product.findOneAndUpdate(
      { name: new RegExp(`^${escapeRe(params.productName)}$`, 'i') },
      { $inc: { stock: params.quantity }, $set: set, $setOnInsert: { name: params.productName } },
      { upsert: true, new: true });
    return { data: { product: p.name, stock: p.stock, unitPrice: p.unitPrice }, events: [{ type: 'stock.updated', payload: { product: p.name, stock: p.stock } }] };
  },

  async set_price({ params }) {
    const p = await Product.findOneAndUpdate({ name: new RegExp(`^${escapeRe(params.productName)}$`, 'i') }, { $set: { unitPrice: params.unitPrice } }, { new: true });
    if (!p) throw new ActionError(`Product "${params.productName}" is not in stock list. Add stock first.`);
    return { data: { product: p.name, unitPrice: p.unitPrice }, events: [{ type: 'stock.updated', payload: { product: p.name } }] };
  },

  async add_customer({ params }) {
    const c = await Customer.create({ name: params.name, phone: params.phone || '' });
    return { data: { name: c.name, phone: c.phone }, events: [{ type: 'customer.created', payload: { customerId: String(c._id) } }] };
  },

  async send_reminder({ params, resolved }) {
    const customer = await customerOf(params, resolved);
    const biz = await business();
    const open = params.invoiceNumber
      ? [await pickInvoice(customer, params.invoiceNumber, { onlyOpen: true })]
      : await Invoice.find({ customerId: customer._id, status: { $ne: 'paid' } }).sort({ date: 1 });
    if (!open.length) throw new ActionError(`${customer.name} owes nothing`);
    const amountDue = open.reduce((s, i) => s + (i.total - i.paid), 0);
    await Reminder.create({ customerId: customer._id, customerName: customer.name, customerPhone: customer.phone, businessName: biz.name, invoiceNumber: params.invoiceNumber || open[0].number, amountDue });
    return {
      data: { customer: customer.name, amountDue, notified: !!customer.phone },
      events: [{ type: 'reminder.sent', payload: { amountDue, invoiceNumber: open[0].number, customerName: customer.name, customerPhone: customer.phone, businessName: biz.name } }],
    };
  },

  async apply_discount({ params, resolved }) {
    const customer = await customerOf(params, resolved);
    const biz = await business();
    const inv = await pickInvoice(customer, params.invoiceNumber, { onlyOpen: false });
    if (inv.total - params.amount < inv.paid) throw new ActionError(`Discount is too large: ${inv.number} already has ${inv.paid} paid`);
    inv.total -= params.amount; inv.discount += params.amount; inv.status = statusOf(inv); await inv.save();
    return {
      data: { customer: customer.name, number: inv.number, discount: params.amount, newTotal: inv.total, status: inv.status },
      events: [{ type: 'invoice.discounted', payload: { number: inv.number, discount: params.amount, newTotal: inv.total, customerName: customer.name, customerPhone: customer.phone, businessName: biz.name } }],
    };
  },

  async query_sales({ params }) {
    const from = startOfPeriod(params.period);
    const [r] = await Invoice.aggregate([{ $match: { date: { $gte: from } } }, { $group: { _id: null, sales: { $sum: '$total' }, count: { $sum: 1 } } }]);
    return { data: { period: params.period, sales: r?.sales || 0, invoices: r?.count || 0 }, events: [] };
  },

  async query_dues({ params, resolved }) {
    const match = { status: { $ne: 'paid' } };
    if (resolved?.customerId) match.customerId = resolved.customerId;
    const rows = await Invoice.aggregate([
      { $match: match },
      { $group: { _id: '$customerId', name: { $first: '$customerName' }, due: { $sum: { $subtract: ['$total', '$paid'] } } } },
      { $sort: { due: -1 } }, { $limit: 10 },
    ]);
    return { data: { customers: rows.map((r) => ({ name: r.name, due: r.due })), totalDue: rows.reduce((s, r) => s + r.due, 0) }, events: [] };
  },

  async query_best_customer({ params }) {
    const rows = await Invoice.aggregate([
      { $match: { date: { $gte: startOfPeriod(params.period) } } },
      { $group: { _id: '$customerId', name: { $first: '$customerName' }, spent: { $sum: '$total' } } },
      { $sort: { spent: -1 } }, { $limit: 1 },
    ]);
    return { data: { period: params.period, best: rows[0] ? { name: rows[0].name, spent: rows[0].spent } : null }, events: [] };
  },

  async query_stock({ params }) {
    const q = params.productName ? { name: new RegExp(escapeRe(params.productName), 'i') } : {};
    const rows = await Product.find(q).sort({ name: 1 }).limit(20).lean();
    return { data: { products: rows.map((p) => ({ name: p.name, stock: p.stock, unitPrice: p.unitPrice })) }, events: [] };
  },
};

// Icon + numbers shown on the confirm card (the UI localises the labels; it never needs English).
function summarize(action, resolved) {
  const p = action.params;
  const customer = resolved?.name || p.customerName || p.name;
  switch (action.type) {
    case 'create_invoice': return { icon: '🧾', type: action.type, customer, amount: total(p.items), items: p.items };
    case 'record_payment': return { icon: '💰', type: action.type, customer, amount: p.amount, invoiceNumber: p.invoiceNumber };
    case 'add_stock': return { icon: '📦', type: action.type, product: p.productName, quantity: p.quantity, price: p.unitPrice };
    case 'set_price': return { icon: '🏷️', type: action.type, product: p.productName, price: p.unitPrice };
    case 'add_customer': return { icon: '👤', type: action.type, customer: p.name, phone: p.phone };
    case 'send_reminder': return { icon: '🔔', type: action.type, customer };
    case 'apply_discount': return { icon: '✂️', type: action.type, customer, amount: p.amount, invoiceNumber: p.invoiceNumber };
    case 'query_sales': return { icon: '📈', type: action.type, period: p.period };
    case 'query_dues': return { icon: '⏳', type: action.type, customer: p.customerName };
    case 'query_best_customer': return { icon: '🏆', type: action.type, period: p.period };
    case 'query_stock': return { icon: '📋', type: action.type, product: p.productName };
    default: return { icon: '❓', type: action.type };
  }
}

module.exports = { EXECUTORS, summarize, ActionError, statusOf };
