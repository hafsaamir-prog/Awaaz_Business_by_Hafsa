// Event bus with two interchangeable backends:
//   kafka  - KafkaJS, tenant id as message key, one consumer group per concern.
//   memory - in-process, used by tests and no-Docker demos. Same envelope, same consumer wrapper.
const crypto = require('node:crypto');
const config = require('../config');
const logger = require('../utils/logger');
const T = require('./topics');
const { runWithTenant } = require('../tenancy/context');

class BusUnavailableError extends Error {
  constructor(msg = 'Event bus unavailable') { super(msg); this.code = 'BUS_UNAVAILABLE'; }
}

function envelope(type, tenantId, payload, requestId) {
  if (!tenantId) throw new Error('Events must carry a tenantId');
  return { eventId: crypto.randomUUID(), type, tenantId, requestId: requestId || '', at: new Date().toISOString(), ...payload };
}

// ---------- backends ----------
function createMemoryBackend() {
  const subs = []; // { group, topics, onMessage }
  let inflight = 0;
  let waiters = [];
  const done = () => { if (inflight === 0) { waiters.forEach((w) => w()); waiters = []; } };
  return {
    name: 'memory',
    async publish(topic, key, event) {
      for (const s of subs) {
        if (!s.topics.includes(topic)) continue;
        inflight++;
        setImmediate(async () => {
          try { await s.onMessage(topic, JSON.parse(JSON.stringify(event))); }
          catch (e) { logger.error({ err: e.message }, 'memory bus handler crashed'); }
          finally { inflight--; done(); }
        });
      }
    },
    async subscribe(group, topics, onMessage) { subs.push({ group, topics, onMessage }); },
    idle: () => new Promise((res) => (inflight === 0 ? res() : waiters.push(res))),
    async close() { subs.length = 0; },
  };
}

function createKafkaBackend() {
  const { Kafka, logLevel } = require('kafkajs');
  const kafka = new Kafka({ clientId: 'awaaz', brokers: config.kafkaBrokers, logLevel: logLevel.NOTHING, retry: { retries: 2, initialRetryTime: 200 } });
  const producer = kafka.producer({ allowAutoTopicCreation: true });
  let ready;
  const connect = () => (ready ??= producer.connect().catch((e) => { ready = undefined; throw e; }));
  const consumers = [];
  return {
    name: 'kafka',
    async publish(topic, key, event) {
      try {
        await Promise.race([
          connect().then(() => producer.send({ topic, messages: [{ key, value: JSON.stringify(event), headers: { 'x-request-id': event.requestId || '' } }] })),
          new Promise((_, rej) => setTimeout(() => rej(new Error('kafka publish timeout')), 4000)),
        ]);
      } catch (e) {
        throw new BusUnavailableError(e.message);
      }
    },
    async subscribe(group, topics, onMessage) {
      const consumer = kafka.consumer({ groupId: group });
      await consumer.connect();
      for (const t of topics) await consumer.subscribe({ topic: t, fromBeginning: false });
      await consumer.run({
        eachMessage: async ({ topic, message }) => {
          let event;
          try { event = JSON.parse(message.value.toString()); } catch { return; }
          await onMessage(topic, event);
        },
      });
      consumers.push(consumer);
    },
    async idle() {},
    async close() { await Promise.allSettled([producer.disconnect(), ...consumers.map((c) => c.disconnect())]); },
  };
}

let backend;
const getBackend = () => (backend ??= config.eventBus === 'kafka' ? createKafkaBackend() : createMemoryBackend());

// ---------- public API ----------
async function publish(topic, type, tenantId, payload = {}, requestId) {
  const event = envelope(type, tenantId, payload, requestId);
  await getBackend().publish(topic, tenantId, event); // key = tenantId keeps per-tenant ordering
  return event;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRIES = 3;

// Wraps a handler with: tenant context, idempotency (event id), retry with backoff, dead-letter topic.
async function subscribe(group, topics, handler, { retries = RETRIES, backoffMs = 150 } = {}) {
  const { ProcessedEvent } = require('../models/tenant');
  await getBackend().subscribe(group, topics, async (topic, event) => {
    if (!event.tenantId || !event.eventId) {
      logger.warn({ topic, group }, 'event without tenantId/eventId -> DLQ');
      return getBackend().publish(T.DLQ, 'unknown', { ...event, dlq: { group, topic, reason: 'missing tenantId/eventId' } }).catch(() => {});
    }
    const ctx = { tenantId: event.tenantId, role: 'owner' };
    await runWithTenant(ctx, async () => {
      // Idempotency: unique (tenant, group, eventId). A duplicate insert means "already handled".
      try { await ProcessedEvent.create({ eventId: event.eventId, group }); }
      catch (e) { if (e.code === 11000) return logger.info({ group, eventId: event.eventId }, 'duplicate event ignored'); throw e; }

      let lastErr;
      for (let attempt = 1; attempt <= retries; attempt++) {
        try { await handler(event, topic); return; }
        catch (e) { lastErr = e; logger.warn({ group, attempt, err: e.message, requestId: event.requestId }, 'consumer attempt failed'); await sleep(backoffMs * 2 ** (attempt - 1)); }
      }
      // exhausted: release the idempotency marker (so a replay can succeed) and dead-letter it
      await ProcessedEvent.deleteOne({ eventId: event.eventId, group }).catch(() => {});
      await getBackend().publish(T.DLQ, event.tenantId, { ...event, dlq: { group, topic, reason: lastErr.message } }).catch(() => {});
      logger.error({ group, eventId: event.eventId, err: lastErr.message }, 'event sent to DLQ');
    });
  });
}

module.exports = {
  publish, subscribe, BusUnavailableError, envelope,
  idle: () => getBackend().idle(),
  close: async () => { if (backend) { await backend.close(); backend = undefined; } },
  backendName: () => getBackend().name,
};
