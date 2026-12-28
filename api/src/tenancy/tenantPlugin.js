// Single enforcement point for multi-tenancy (shared collections + tenant key).
// - Owner role: every query is filtered by { tenantId }.
// - Customer role: only models flagged `customerVisible` are readable, filtered by customerPhone.
// - No context at all: throw (fail closed).
const { currentStore } = require('./context');

const QUERY_OPS = [
  'find', 'findOne', 'countDocuments', 'findOneAndUpdate', 'findOneAndDelete',
  'updateOne', 'updateMany', 'deleteOne', 'deleteMany', 'distinct',
];

module.exports = function tenantPlugin(schema, opts = {}) {
  const { customerVisible = false } = opts;
  schema.add({ tenantId: { type: String, required: true, index: true } });

  function scope() {
    const s = currentStore();
    if (s.role === 'customer') {
      if (!customerVisible) throw new Error('Customers cannot access this collection');
      if (!s.phone) throw new Error('No customer context: refusing to query');
      return { customerPhone: s.phone };
    }
    if (!s.tenantId) throw new Error('No tenant context: refusing to query');
    return { tenantId: s.tenantId };
  }

  schema.pre(QUERY_OPS, function () {
    this.where(scope());
  });

  schema.pre('validate', function () {
    const s = currentStore();
    if (s.role === 'customer') throw new Error('Customers cannot write');
    if (!this.tenantId) this.tenantId = s.tenantId;
    if (this.tenantId !== s.tenantId) throw new Error('Cross-tenant write refused');
  });

  schema.pre('aggregate', function () {
    this.pipeline().unshift({ $match: scope() });
  });

  // insertMany skips document middleware: stamp and verify here.
  // Mongoose 9 passes (docs, options) to this hook (no `next`); older versions passed (next, docs).
  schema.pre('insertMany', function (...args) {
    const docs = args.find((a) => Array.isArray(a)) || [];
    const s = currentStore();
    if (s.role === 'customer' || !s.tenantId) throw new Error('No tenant context: refusing to write');
    for (const d of docs) {
      if (d.tenantId && d.tenantId !== s.tenantId) throw new Error('Cross-tenant write refused');
      d.tenantId = s.tenantId;
    }
  });
};

// Helper for events/system jobs that must operate on an explicit tenant (e.g. Kafka consumers).
module.exports.QUERY_OPS = QUERY_OPS;
