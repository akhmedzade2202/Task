const { Kafka, Partitioners } = require('kafkajs');
const logger = require('../utils/logger');

let producer = null;

function createKafkaClient() {
  return new Kafka({
    clientId: process.env.KAFKA_CLIENT_ID || 'auth-gateway',
    brokers: process.env.KAFKA_BROKERS.split(','),
    retry: {
      initialRetryTime: 300,
      retries: 10,
    },
  });
}

async function getProducer() {
  if (producer) return producer;

  const kafka = createKafkaClient();
  producer = kafka.producer({
    createPartitioner: Partitioners.LegacyPartitioner,
    allowAutoTopicCreation: false,
    idempotent: true,
  });

  await producer.connect();
  logger.info('Kafka producer connected');
  return producer;
}

async function publishAuthEvent(eventType, payload) {
  try {
    const p = await getProducer();
    const topic = process.env.KAFKA_TOPIC_AUTH_EVENTS;

    const message = {
      key: payload.userId || payload.ip || 'anonymous',
      value: JSON.stringify({
        eventId: require('crypto').randomUUID(),
        eventType,
        timestamp: new Date().toISOString(),
        ...payload,
      }),
      headers: {
        'event-type': eventType,
        'source-service': 'auth-gateway',
      },
    };

    await p.send({ topic, messages: [message] });
    logger.info('Auth event published', { eventType, topic });
  } catch (err) {
    logger.warn('Kafka publish failed, skipping', { err: err.message });
  }
}

async function disconnectProducer() {
  if (producer) {
    await producer.disconnect();
    producer = null;
  }
}

module.exports = { getProducer, publishAuthEvent, disconnectProducer };
