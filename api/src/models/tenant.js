// Every model here uses the tenant plugin: queries are scoped in ONE place (tenancy/tenantPlugin.js).
const mongoose = require('mongoose');
const tenantPlugin = require('../tenancy/tenantPlugin');
const { Schema } = mongoose;

function tenantModel(name, schema, opts) {
  schema.plugin(tenantPlugin, opts);
  return mongoose.model(name, schema);
}

const Customer = tenantModel('Customer', new Schema({
  name: { type: String, required: true, trim: true },
  phone: { type: String, default: '' },
}, { timestamps: true }).index({ tenantId: 1, name: 1 }).index({ tenantId: 1, phone: 1 }));

const Product = tenantModel('Product', new Schema({
  name: { type: String, required: true, trim: true },
  stock: { type: Number, default: 0 },
  unitPrice: { type: Number, default: 0 },
}, { timestamps: true }).index({ tenantId: 1, name: 1 }, { unique: true }));

// Per-tenant invoice counter -> invoice numbers unique within a business.
const Counter = tenantModel('Counter', new Schema({
  key: { type: String, required: true },
  seq: { type: Number, default: 0 },
}).index({ tenantId: 1, key: 1 }, { unique: true }));

const itemSchema = new Schema({
  name: String, quantity: { type: Number, min: 0 }, unitPrice: { type: Number, min: 0 },
}, { _id: false });

const Invoice = tenantModel('Invoice', new Schema({
  number: { type: String, required: true },
  customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
  customerName: String,
  customerPhone: { type: String, default: '', index: true },
  businessName: String,
  items: [itemSchema],
  discount: { type: Number, default: 0 },
  total: { type: Number, required: true },
  paid: { type: Number, default: 0 },
  status: { type: String, enum: ['unpaid', 'partly_paid', 'paid'], default: 'unpaid' },
  date: { type: Date, default: Date.now },
}, { timestamps: true })
  .index({ tenantId: 1, number: 1 }, { unique: true })
  .index({ tenantId: 1, customerId: 1, date: -1 })
  .index({ tenantId: 1, status: 1, date: -1 })
  .index({ tenantId: 1, date: -1 }), { customerVisible: true });

const Payment = tenantModel('Payment', new Schema({
  invoiceId: { type: Schema.Types.ObjectId, ref: 'Invoice', required: true },
  invoiceNumber: String,
  customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
  customerName: String,
  customerPhone: { type: String, default: '', index: true },
  businessName: String,
  amount: { type: Number, required: true, min: 0 },
  date: { type: Date, default: Date.now },
}, { timestamps: true }).index({ tenantId: 1, date: -1 }), { customerVisible: true });

const Reminder = tenantModel('Reminder', new Schema({
  customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
  customerName: String,
  customerPhone: { type: String, default: '', index: true },
  businessName: String,
  invoiceNumber: String,
  amountDue: Number,
}, { timestamps: true }).index({ tenantId: 1, createdAt: -1 }), { customerVisible: true });

const Notification = tenantModel('Notification', new Schema({
  customerPhone: { type: String, required: true, index: true },
  businessName: String,
  kind: { type: String, enum: ['invoice', 'payment', 'reminder', 'discount'], required: true },
  message: Object,
  read: { type: Boolean, default: false },
}, { timestamps: true }).index({ customerPhone: 1, createdAt: -1 }), { customerVisible: true });

// One row per voice command: history, status, pending interpretation and expiry.
const VoiceCommand = tenantModel('VoiceCommand', new Schema({
  requestId: String,
  language: String,
  status: {
    type: String,
    enum: ['listening', 'understanding', 'needs_input', 'ready', 'executing', 'done', 'cancelled', 'expired', 'failed', 'unsupported'],
    default: 'listening',
  },
  transcript: String,       // original-language transcript
  english: String,          // translation
  confidence: Number,
  interpretation: Object,   // validated JSON (actions + questions)
  clarification: Object,    // { question, options } when we need the owner to choose
  summary: Object,          // icon/number summary shown on the confirm card
  results: Array,           // per-action outcome after execution
  error: String,
  expiresAt: Date,
}, { timestamps: true }).index({ tenantId: 1, createdAt: -1 }));

const AuditEntry = tenantModel('AuditEntry', new Schema({
  eventId: { type: String, required: true },
  type: String,
  requestId: String,
  payload: Object,
  at: Date,
}).index({ tenantId: 1, eventId: 1 }, { unique: true }));

// Idempotency ledger: a consumer group processes an eventId at most once (unique index).
const ProcessedEvent = tenantModel('ProcessedEvent', new Schema({
  eventId: { type: String, required: true },
  group: { type: String, required: true },
  at: { type: Date, default: Date.now },
}).index({ tenantId: 1, group: 1, eventId: 1 }, { unique: true }));

module.exports = {
  Customer, Product, Counter, Invoice, Payment, Reminder, Notification,
  VoiceCommand, AuditEntry, ProcessedEvent,
};
