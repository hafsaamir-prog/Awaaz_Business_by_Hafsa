// Resolve spoken customer names to real customers BEFORE the owner confirms.
// 0 matches -> ask to add the customer; >1 matches -> ask the owner to choose. Never guess.
const { Customer } = require('../models/tenant');
const { NEEDS_CUSTOMER } = require('../actions/schemas');

const TITLES = /\b(mr|mrs|ms|miss|sir|madam|sahib|saab|bhai|baji|haji|ch|chaudhry|choudhary|uncle|aunty)\.?\b/gi;
const norm = (s) => s.replace(TITLES, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function findCandidates(name) {
  const n = norm(name);
  if (!n) return [];
  const all = await Customer.find({ name: new RegExp(escapeRe(n.split(' ')[0]), 'i') }).limit(20).lean();
  const exact = all.filter((c) => norm(c.name) === n);
  if (exact.length) return exact;
  const starts = all.filter((c) => norm(c.name).startsWith(n) || n.startsWith(norm(c.name)));
  return starts.length ? starts : all.filter((c) => norm(c.name).includes(n));
}

const maskPhone = (p) => (p ? `${p.slice(0, 4)}***${p.slice(-2)}` : '');

/**
 * actions: validated [{type, params, resolved?}]
 * Returns { actions (with .resolved), clarification | null }
 */
async function resolveCustomers(actions) {
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i];
    const name = a.params.customerName;
    if (!name || !(NEEDS_CUSTOMER.has(a.type) || a.type === 'query_dues')) continue;
    if (a.resolved?.customerId || a.resolved?.createNew) continue; // already chosen by the owner
    const found = await findCandidates(name);
    if (found.length === 1) { a.resolved = { customerId: String(found[0]._id), name: found[0].name, phone: found[0].phone }; continue; }
    if (found.length > 1) {
      return { actions, clarification: { kind: 'choose_customer', actionIndex: i, name, options: found.map((c) => ({ customerId: String(c._id), name: c.name, phone: maskPhone(c.phone) })) } };
    }
    return { actions, clarification: { kind: 'unknown_customer', actionIndex: i, name, options: [] } };
  }
  return { actions, clarification: null };
}

module.exports = { resolveCustomers, findCandidates, norm };
