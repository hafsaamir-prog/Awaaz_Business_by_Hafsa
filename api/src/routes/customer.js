// Customer portal. Tenant plugin scopes every read to { customerPhone } taken from the verified token,
// so a customer sees only their own documents, across every business that sent them something.
const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const { Invoice, Payment, Reminder, Notification } = require('../models/tenant');

router.use(requireAuth('customer'));

router.get('/me', (req, res) => res.json({ role: 'customer' }));
router.get('/invoices', async (req, res) => res.json(await Invoice.find().sort({ date: -1 }).limit(100).select('number businessName items total paid status date').lean()));
router.get('/payments', async (req, res) => res.json(await Payment.find().sort({ date: -1 }).limit(100).select('invoiceNumber businessName amount date').lean()));
router.get('/reminders', async (req, res) => res.json(await Reminder.find().sort({ createdAt: -1 }).limit(100).select('invoiceNumber businessName amountDue createdAt').lean()));
router.get('/notifications', async (req, res) => res.json(await Notification.find().sort({ createdAt: -1 }).limit(100).lean()));

module.exports = router;
