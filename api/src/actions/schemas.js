// Strict JSON schemas for every action the system may perform. This file is the single source of truth:
// the executor, the validator and the LLM prompt (via describeCatalogue) are all generated from it.
const { z } = require('zod');

const name = z.string().trim().min(1).max(80);
const money = z.number().positive().max(100_000_000);
const phone = z.string().trim().regex(/^\+?[0-9\-\s]{10,15}$/, 'invalid phone').transform(normalizePhone);
const period = z.enum(['today', 'week', 'month']);

function normalizePhone(p) {
  let d = String(p).replace(/[^\d+]/g, '');
  if (d.startsWith('+')) return d;
  if (d.startsWith('00')) return `+${d.slice(2)}`;
  if (d.startsWith('0')) return `+92${d.slice(1)}`; // Pakistan default
  if (d.startsWith('92')) return `+${d}`;
  return `+92${d}`;
}

const item = z.object({ name, quantity: z.number().positive().max(100000).default(1), unitPrice: money }).strict();

const PARAMS = {
  create_invoice: z.object({ customerName: name, items: z.array(item).min(1).max(20) }).strict(),
  record_payment: z.object({ customerName: name, amount: money, invoiceNumber: z.string().max(30).optional() }).strict(),
  add_stock: z.object({ productName: name, quantity: z.number().int().positive().max(1_000_000), unitPrice: money.optional() }).strict(),
  set_price: z.object({ productName: name, unitPrice: money }).strict(),
  add_customer: z.object({ name, phone: phone.optional() }).strict(),
  send_reminder: z.object({ customerName: name, invoiceNumber: z.string().max(30).optional() }).strict(),
  apply_discount: z.object({ customerName: name, amount: money, invoiceNumber: z.string().max(30).optional() }).strict(),
  query_sales: z.object({ period: period.default('today') }).strict(),
  query_dues: z.object({ customerName: name.optional() }).strict(),
  query_best_customer: z.object({ period: period.default('month') }).strict(),
  query_stock: z.object({ productName: name.optional() }).strict(),
};

// Human description used in the LLM prompt (kept next to the schema so they cannot drift apart).
const DESCRIPTIONS = {
  create_invoice: 'Create and send an invoice. params: customerName, items[{name, quantity (default 1), unitPrice}]. If the owner gives only a total for one thing, use quantity 1 and unitPrice = total.',
  record_payment: 'Record a payment received from a customer. params: customerName, amount, invoiceNumber (optional).',
  add_stock: 'Add stock of a product. params: productName, quantity, unitPrice (optional, sets the selling price).',
  set_price: 'Change the selling price of a product. params: productName, unitPrice.',
  add_customer: 'Create a customer. params: name, phone (optional).',
  send_reminder: 'Send a payment reminder to a customer. params: customerName, invoiceNumber (optional).',
  apply_discount: 'Reduce the total of a customer invoice (default: their latest). params: customerName, amount, invoiceNumber (optional).',
  query_sales: 'Question: how much was sold. params: period = today | week | month.',
  query_dues: 'Question: who owes money / how much does one customer owe. params: customerName (optional).',
  query_best_customer: 'Question: who is the best customer (by purchases). params: period = today | week | month.',
  query_stock: 'Question: how much stock is left. params: productName (optional).',
};

const READ_ONLY = new Set(['query_sales', 'query_dues', 'query_best_customer', 'query_stock']);
const NEEDS_CUSTOMER = new Set(['create_invoice', 'record_payment', 'send_reminder', 'apply_discount']);

const RawInterpretation = z.object({
  actions: z.array(z.object({ type: z.string(), params: z.record(z.string(), z.any()).default({}) })).max(5).default([]),
  unsupported: z.array(z.object({ request: z.string().max(300), reason: z.string().max(300) })).max(5).default([]),
  confidence: z.number().min(0).max(1).default(0),
}).strict();

const stripEmpty = (o) => {
  if (Array.isArray(o)) return o.map(stripEmpty);
  if (o && typeof o === 'object') {
    return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => [k, stripEmpty(v)]));
  }
  return o;
};

const valueAt = (obj, path) => path.reduce((a, k) => (a == null ? undefined : a[k]), obj);

/**
 * Validate raw model output. NEVER throws and never executes anything.
 * Returns { actions: [{type, params}], unsupported, missing: [{actionIndex, field}], invalid: [{actionIndex, field, message}], confidence }
 */
function validateInterpretation(raw) {
  const parsed = RawInterpretation.safeParse(raw);
  if (!parsed.success) return { ok: false, actions: [], unsupported: [], missing: [], invalid: [{ actionIndex: -1, field: 'response', message: 'model output is not valid JSON of the expected shape' }], confidence: 0 };
  const { unsupported, confidence } = parsed.data;
  const out = { ok: true, actions: [], unsupported: [...unsupported], missing: [], invalid: [], confidence };
  for (const a of parsed.data.actions) {
    const schema = PARAMS[a.type];
    if (!schema) { out.unsupported.push({ request: a.type, reason: 'This action does not exist in the catalogue' }); continue; }
    const params = stripEmpty(a.params);
    const r = schema.safeParse(params);
    const index = out.actions.length;
    if (r.success) { out.actions.push({ type: a.type, params: r.data }); continue; }
    out.actions.push({ type: a.type, params });
    for (const issue of r.error.issues) {
      const path = issue.path.length ? issue.path : [issue.code === 'unrecognized_keys' ? issue.keys?.[0] : 'params'];
      const field = path.join('.');
      if (valueAt(params, issue.path) === undefined && issue.code !== 'unrecognized_keys') out.missing.push({ actionIndex: index, field });
      else out.invalid.push({ actionIndex: index, field, message: issue.message });
    }
  }
  return out;
}

const describeCatalogue = () => Object.entries(DESCRIPTIONS).map(([t, d]) => `- ${t}: ${d}`).join('\n');

module.exports = { PARAMS, DESCRIPTIONS, READ_ONLY, NEEDS_CUSTOMER, validateInterpretation, describeCatalogue, normalizePhone };
