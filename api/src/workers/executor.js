// Consumer group "executor": command.confirmed -> run catalogue actions -> publish domain events.
// This is the ONLY place that runs executors, and only for validated, confirmed commands.
const bus = require('../events/bus');
const T = require('../events/topics');
const logger = require('../utils/logger');
const { VoiceCommand, Customer } = require('../models/tenant');
const { EXECUTORS, ActionError } = require('../actions/catalogue');
const { linkCustomer } = require('../services/auth');
const { currentTenant } = require('../tenancy/context');
const commands = require('../services/commands');
const { PARAMS } = require('../actions/schemas');

async function handle(event) {
  const { commandId, requestId } = event;
  const cmd = await VoiceCommand.findById(commandId);
  if (!cmd || cmd.status !== 'executing') return logger.warn({ commandId, requestId }, 'executor: command not executing, skipped');
  const results = [];
  const domain = [];
  for (const action of cmd.interpretation.actions) {
    const exec = EXECUTORS[action.type];
    try {
      if (!exec || !PARAMS[action.type]) throw new ActionError('Action is not in the catalogue');
      const params = PARAMS[action.type].parse(action.params); // re-validate right before running
      let resolved = action.resolved;
      if (resolved?.createNew) { // owner chose "add this customer"
        const c = await Customer.create({ name: resolved.name, phone: '' });
        resolved = { customerId: String(c._id), name: c.name };
        domain.push({ type: 'customer.created', payload: { customerId: String(c._id) } });
      }
      const r = await exec({ params, resolved });
      if (action.type === 'add_customer' && r.data.phone) await linkCustomer(r.data.phone, currentTenant());
      if (resolved?.customerId) {
        const c = await Customer.findById(resolved.customerId).lean();
        if (c?.phone) await linkCustomer(c.phone, currentTenant());
      }
      results.push({ type: action.type, ok: true, data: r.data });
      domain.push(...r.events);
    } catch (e) {
      if (!(e instanceof ActionError)) throw e; // unexpected -> retried, then DLQ
      results.push({ type: action.type, ok: false, message: e.message });
    }
  }
  const anyOk = results.some((r) => r.ok);
  await commands.setStatus(commandId, anyOk ? 'done' : 'failed', { results, error: anyOk ? undefined : 'action_failed' }, requestId);
  for (const d of domain) await bus.publish(T.DOMAIN, d.type, event.tenantId, d.payload, requestId);
}

const start = () => bus.subscribe(T.GROUPS.EXECUTOR, [T.CONFIRMED], handle);
module.exports = { start, handle };
