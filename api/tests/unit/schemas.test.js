const { validateInterpretation, PARAMS, describeCatalogue } = require('../../src/actions/schemas');
const mock = require('../../src/ai/mockInterpreter');

describe('intent validation (stage d)', () => {
  test('accepts a well-formed invoice and normalises numbers', () => {
    const r = validateInterpretation({ confidence: 0.9, actions: [{ type: 'create_invoice', params: { customerName: 'Ahmed', items: [{ name: 'machine', quantity: 1, unitPrice: 12000 }] } }] });
    expect(r.missing).toEqual([]);
    expect(r.invalid).toEqual([]);
    expect(r.actions[0].params.items[0].unitPrice).toBe(12000);
  });

  test('missing amount is reported as missing, never guessed', () => {
    const r = validateInterpretation(mock.interpret('Send an invoice to Ahmed for tea'));
    expect(r.missing).toEqual([{ actionIndex: 0, field: 'items.0.unitPrice' }]);
  });

  test('null / empty values count as missing', () => {
    const r = validateInterpretation({ confidence: 0.9, actions: [{ type: 'record_payment', params: { customerName: 'Ahmed', amount: null } }] });
    expect(r.missing).toEqual([{ actionIndex: 0, field: 'amount' }]);
  });

  test('actions outside the catalogue never survive (moved to unsupported)', () => {
    const r = validateInterpretation({ confidence: 0.9, actions: [{ type: 'delete_database', params: {} }, { type: 'query_sales', params: {} }] });
    expect(r.actions.map((a) => a.type)).toEqual(['query_sales']);
    expect(r.unsupported[0].reason).toMatch(/catalogue/);
  });

  test('unknown extra fields are rejected (strict schemas)', () => {
    const r = validateInterpretation({ confidence: 1, actions: [{ type: 'record_payment', params: { customerName: 'A', amount: 5, sneaky: 'x' } }] });
    expect(r.invalid.length).toBe(1);
  });

  test('negative or absurd amounts are invalid', () => {
    expect(PARAMS.record_payment.safeParse({ customerName: 'A', amount: -5 }).success).toBe(false);
    expect(PARAMS.record_payment.safeParse({ customerName: 'A', amount: 1e12 }).success).toBe(false);
  });

  test('garbage model output does not throw', () => {
    expect(validateInterpretation('not json').ok).toBe(false);
    expect(validateInterpretation({ actions: 'nope' }).ok).toBe(false);
    expect(validateInterpretation(null).ok).toBe(false);
  });

  test('phone numbers are normalised to +92 format', () => {
    expect(PARAMS.add_customer.parse({ name: 'Sana', phone: '0300-1234567' }).phone).toBe('+923001234567');
  });

  test('catalogue description lists every action', () => {
    for (const t of Object.keys(PARAMS)) expect(describeCatalogue()).toContain(t);
  });
});

describe('open-ended speech (mock interpreter)', () => {
  const types = (s) => validateInterpretation(mock.interpret(s)).actions.map((a) => a.type);
  test('several instructions in one sentence', () => {
    expect(types('Give Mr. Ahmed Rs. 500 off his last bill, and tell me who my best customer is this month.')).toEqual(['apply_discount', 'query_best_customer']);
  });
  test('self-correction uses the corrected amount', () => {
    const r = validateInterpretation(mock.interpret('Send an invoice of 5000 to Ahmed, no make it 6000'));
    expect(r.actions[0].params.items[0].unitPrice).toBe(6000);
  });
  test('unrelated request is unsupported, not guessed', () => {
    const r = validateInterpretation(mock.interpret('Order me a pizza'));
    expect(r.actions).toEqual([]);
    expect(r.unsupported.length).toBe(1);
  });
  test('follow-up answer fills the missing amount', () => {
    const first = validateInterpretation(mock.interpret('Send an invoice to Ahmed for tea'));
    const filled = validateInterpretation(mock.interpret('four thousand 4000', { previous: { actions: first.actions, missing: first.missing } }));
    expect(filled.missing).toEqual([]);
    expect(filled.actions[0].params.items[0].unitPrice).toBe(4000);
  });
});
