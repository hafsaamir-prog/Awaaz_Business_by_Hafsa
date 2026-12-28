// Run once after Kafka is up: npm run topics
const { Kafka } = require('kafkajs');
const config = require('../src/config');
const T = require('../src/events/topics');

(async () => {
  const kafka = new Kafka({ clientId: 'awaaz-setup', brokers: config.kafkaBrokers });
  const admin = kafka.admin();
  await admin.connect();
  const topics = [T.VOICE_RECEIVED, T.STATUS, T.INTERPRETED, T.CONFIRMED, T.DOMAIN].map((topic) => ({ topic, numPartitions: 3 }));
  topics.push({ topic: T.DLQ, numPartitions: 1 });
  const created = await admin.createTopics({ topics, waitForLeaders: true });
  console.log(created ? 'topics created' : 'topics already exist', topics.map((t) => t.topic).join(', '));
  await admin.disconnect();
})().catch((e) => { console.error('Kafka not reachable:', e.message); process.exit(1); });
