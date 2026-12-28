// Rule-based stand-in for the LLM (AI_MODE=mock). It reads ENGLISH text, so tests and demos need no GPU,
// no internet and no model download. Output has the same raw shape the real LLM must produce; the
// strict validator in actions/schemas.js treats both identically.
const num = (s) => (s == null ? undefined : Number(String(s).replace(/,/g, '')));
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const MONEY = '(?:rs\\.?|rupees)?\\s*([\\d,]+(?:\\.\\d+)?)\\s*(?:rupees|rs\\.?)?';
const NAME = '(?:mr\\.?|mrs\\.?|ms\\.?|miss)?\\s*([a-z][a-z]+)';

// "send invoice of 5000 to ahmed, no make it 6000" -> replace the earlier amount with the corrected one
function applyCorrections(text) {
  const m = text.match(new RegExp(`^(.*?)[,.]?\\s*\\b(?:no|sorry|wait|actually)\\b[,.]?\\s*(?:make it|i meant|it is|it's|change it to|say)\\s*${MONEY}(.*)$`, 'i'));
  if (!m) return text;
  const [, before, amount, after] = m;
  const replaced = before.replace(/([\d,]{3,})/, amount.replace(/,/g, ''));
  return (replaced + ' ' + after).trim();
}

function parseClause(raw) {
  const t = raw.toLowerCase().trim().replace(/\s+/g, ' ');
  let m;

  if ((m = t.match(new RegExp(`(?:(?:send|create|make|generate)\\s+(?:an?\\s+)?)?(?:invoice|bill)(?:\\s+of)?(?:\\s+${MONEY})?\\s+(?:to|for)\\s+${NAME}(?:\\s+for\\s+(?:the\\s+)?(.+))?`)))) {
    let item = (m[3] || '').replace(/\b(he|she|they)\s+(bought|purchased|took)\b.*$/, '').replace(/^(the\s+)?(product|goods|items?)$/, '').trim();
    return { type: 'create_invoice', params: { customerName: cap(m[2]), items: [{ name: item || 'goods', quantity: 1, unitPrice: num(m[1]) }] } };
  }
  if ((m = t.match(new RegExp(`${NAME}\\s+(?:has\\s+)?paid\\s+${MONEY}`))) || (m = t.match(new RegExp(`(?:received|got|record(?:ed)?(?:\\s+a)?\\s+payment of)\\s+${MONEY}\\s+from\\s+${NAME}`)))) {
    const reversed = /^(received|got|record)/.test(t);
    return { type: 'record_payment', params: { customerName: cap(reversed ? m[2] : m[1]), amount: num(reversed ? m[1] : m[2]) } };
  }
  if ((m = t.match(new RegExp(`add\\s+(?:a\\s+)?new\\s+customer,?\\s*${NAME}(?:,?\\s*phone(?:\\s*number)?\\s*([\\d\\-+ ]{10,}))?`)))) {
    return { type: 'add_customer', params: { name: cap(m[1]), phone: m[2]?.trim() } };
  }
  if ((m = t.match(new RegExp(`add\\s+(\\d+)\\s+(?:packets?|boxes|box|pieces?|kg|bags?|bottles?|dozens?)?\\s*(?:of\\s+)?(.+?)(?:\\s+at\\s+${MONEY})?(?:\\s+each)?$`)))) {
    return { type: 'add_stock', params: { productName: m[2].trim(), quantity: num(m[1]), unitPrice: num(m[3]) } };
  }
  if ((m = t.match(new RegExp(`(?:set|change|make)\\s+(?:the\\s+)?price of\\s+(.+?)\\s+(?:to|as)\\s+${MONEY}`)))) {
    return { type: 'set_price', params: { productName: m[1].trim(), unitPrice: num(m[2]) } };
  }
  if ((m = t.match(new RegExp(`remind\\s+${NAME}`)))) return { type: 'send_reminder', params: { customerName: cap(m[1]) } };
  if ((m = t.match(new RegExp(`give\\s+${NAME}\\s+${MONEY}\\s+off`)))) return { type: 'apply_discount', params: { customerName: cap(m[1]), amount: num(m[2]) } };
  if (/how much did i sell|total sales|my sales/.test(t)) {
    return { type: 'query_sales', params: { period: /week/.test(t) ? 'week' : /month/.test(t) ? 'month' : 'today' } };
  }
  if (/best customer|top customer/.test(t)) return { type: 'query_best_customer', params: { period: /today/.test(t) ? 'today' : /week/.test(t) ? 'week' : 'month' } };
  if ((m = t.match(new RegExp(`how much (?:does )?${NAME} owe`)))) return { type: 'query_dues', params: { customerName: cap(m[1]) } };
  if (/who (?:still )?owes|pending (?:payments|dues)|outstanding/.test(t)) return { type: 'query_dues', params: {} };
  if ((m = t.match(/how (?:much|many) (.+?) (?:do i have|is left|are left|left)/))) return { type: 'query_stock', params: { productName: m[1].trim() } };
  if (/stock/.test(t)) return { type: 'query_stock', params: {} };
  return null;
}

// Fill details the owner just spoke into the draft from the previous turn (follow-up answer).
function fillFollowUp(previous, text) {
  const nums = (text.match(/[\d,]+(?:\.\d+)?/g) || []).map(num);
  const words = text.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w && !['mr', 'mrs', 'the', 'it', 'is', 'to', 'for', 'rupees', 'rs'].includes(w));
  const actions = JSON.parse(JSON.stringify(previous.actions));
  for (const miss of previous.missing || []) {
    const a = actions[miss.actionIndex];
    if (!a) continue;
    const leaf = miss.field.split('.').pop();
    if (['amount', 'unitPrice', 'quantity'].includes(leaf) && nums.length) {
      if (miss.field.startsWith('items.')) { const i = Number(miss.field.split('.')[1]); a.params.items[i] = { ...a.params.items[i], [leaf]: nums.shift() }; }
      else a.params[leaf] = nums.shift();
    } else if (['customerName', 'name', 'productName'].includes(leaf) && words.length) a.params[leaf] = cap(words[0]);
    else if (leaf === 'phone') { const p = text.match(/[\d\-+ ]{10,}/); if (p) a.params.phone = p[0].trim(); }
  }
  return actions;
}

function interpret(english, context = {}) {
  if (context.previous?.actions?.length) {
    return { actions: fillFollowUp(context.previous, english), unsupported: [], confidence: 0.85 };
  }
  // drop dots of abbreviations (Rs. Mr. Mrs. Ms.) so they are not read as sentence ends
  const abbr = english.replace(/\b(rs|mr|mrs|ms)\.\s*/gi, '$1 ');
  const cleaned = applyCorrections(abbr);
  const clauses = cleaned.split(/(?:[.;?!]\s|[.;?!]$|,?\s+and\s+(?=(?:tell|also|send|give|add|remind|how|who|record|create|make)\b)|\s+then\s+|,\s*(?=(?:tell|also|send|give|add|remind|how|who|record)\b))/i).map((c) => c && c.trim()).filter(Boolean);
  const actions = []; const unsupported = [];
  for (const c of clauses) {
    const a = parseClause(c.replace(/^(also|please|and|tell me)\s+/i, (x) => (x.startsWith('tell') ? 'tell me ' : '')));
    if (a) actions.push(a); else unsupported.push({ request: c.slice(0, 200), reason: 'I cannot do this yet' });
  }
  return { actions, unsupported, confidence: unsupported.length && !actions.length ? 0.2 : unsupported.length ? 0.6 : 0.9 };
}

module.exports = { interpret, applyCorrections };
