const fs = require('fs');
const Joi = require('joi');
const passport = require('passport');

// Mock dependencies
jest.mock('ioredis', () => {
  return jest.fn().mockImplementation(() => {
    return {
      on: jest.fn(),
      set: jest.fn().mockResolvedValue('OK'),
      get: jest.fn().mockResolvedValue(null),
    };
  });
});

jest.mock('kafkajs', () => {
  const mockProducer = {
    connect: jest.fn().mockResolvedValue(undefined),
    send: jest.fn().mockResolvedValue(undefined),
    disconnect: jest.fn().mockResolvedValue(undefined),
  };
  return {
    Kafka: jest.fn().mockImplementation(() => ({
      producer: jest.fn().mockReturnValue(mockProducer),
    })),
    Partitioners: {
      LegacyPartitioner: () => {},
    },
  };
});

jest.mock('@grpc/grpc-js', () => {
  const mockClient = {
    someMethod: jest.fn((req, cb) => cb(null, { ok: true })),
    failMethod: jest.fn((req, cb) => cb(new Error('grpc error'), null)),
  };
  return {
    credentials: {
      createSsl: jest.fn().mockReturnValue('mock-ssl-creds'),
    },
    loadPackageDefinition: jest.fn().mockReturnValue({
      user: {
        UserService: jest.fn().mockImplementation(() => mockClient),
      },
    }),
  };
});

jest.mock('@grpc/proto-loader', () => ({
  loadSync: jest.fn().mockReturnValue({}),
}));

describe('Configuration Modules Tests', () => {
  let originalEnv;

  beforeAll(() => {
    originalEnv = { ...process.env };
    // Create temp keys files mock
    jest.spyOn(fs, 'readFileSync').mockImplementation((path) => Buffer.from('mock cert content'));
  });

  afterAll(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    jest.isolateModules(() => {
      // Refresh module state between runs if needed
    });
  });

  describe('env.js', () => {
    test('validateEnv throws error when key configuration is missing', () => {
      process.env = {}; // Clear environment
      const { validateEnv } = require('../../src/config/env');
      expect(() => validateEnv()).toThrow(/Environment validation failed/);
    });

    test('validateEnv returns validated value if all parameters are correct', () => {
      process.env = {
        JWT_PRIVATE_KEY_PATH: '/fake/private.pem',
        JWT_PUBLIC_KEY_PATH: '/fake/public.pem',
        REDIS_HOST: 'localhost',
        KAFKA_BROKERS: 'localhost:9092',
        GOOGLE_CLIENT_ID: 'gid',
        GOOGLE_CLIENT_SECRET: 'gsecret',
        GOOGLE_CALLBACK_URL: 'http://localhost/auth/google/callback',
        GITHUB_CLIENT_ID: 'ghid',
        GITHUB_CLIENT_SECRET: 'ghsecret',
        GITHUB_CALLBACK_URL: 'http://localhost/auth/github/callback',
        ALLOWED_ORIGINS: 'http://localhost',
        GRPC_USER_SERVICE_URL: 'localhost:50051',
        GRPC_TLS_CA_CERT_PATH: '/fake/ca.pem',
        GRPC_TLS_CLIENT_CERT_PATH: '/fake/client.pem',
        GRPC_TLS_CLIENT_KEY_PATH: '/fake/key.pem',
      };
      const { validateEnv } = require('../../src/config/env');
      const val = validateEnv();
      expect(val.REDIS_HOST).toBe('localhost');
      expect(val.JWT_ACCESS_TTL).toBe('15m');
    });
  });

  describe('logger.js', () => {
    test('logger handles logs without throwing', () => {
      const logger = require('../../src/utils/logger');
      expect(typeof logger.info).toBe('function');
      expect(typeof logger.warn).toBe('function');
      expect(typeof logger.error).toBe('function');
      logger.info('Test log', { meta: 'value' });
    });
  });

  describe('redis.js', () => {
    test('getRedisClient initializes ioredis client', () => {
      process.env.REDIS_HOST = 'localhost';
      process.env.REDIS_PORT = '6379';
      const { getRedisClient } = require('../../src/config/redis');
      const client = getRedisClient();
      expect(client).toBeDefined();
      // Second call returns cached client
      const client2 = getRedisClient();
      expect(client2).toBe(client);
    });
  });

  describe('kafka.js', () => {
    test('getProducer returns a producer and publishAuthEvent publishes messages', async () => {
      process.env.KAFKA_BROKERS = 'localhost:9092';
      process.env.KAFKA_TOPIC_AUTH_EVENTS = 'auth.events';
      
      const kafkaConfig = require('../../src/config/kafka');
      const producer = await kafkaConfig.getProducer();
      expect(producer).toBeDefined();

      await kafkaConfig.publishAuthEvent('LOGIN_SUCCESS', { userId: 'u1' });
      expect(producer.send).toHaveBeenCalled();

      await kafkaConfig.disconnectProducer();
      expect(producer.disconnect).toHaveBeenCalled();
    });

    test('publishAuthEvent catches errors and logs them', async () => {
      const kafkaConfig = require('../../src/config/kafka');
      const producer = await kafkaConfig.getProducer();
      producer.send.mockRejectedValueOnce(new Error('Kafka failed'));

      await expect(kafkaConfig.publishAuthEvent('LOGIN_SUCCESS', { userId: 'u1' })).resolves.not.toThrow();
    });
  });

  describe('grpc.js', () => {
    test('getUserServiceClient returns client and grpcCall works', async () => {
      process.env.GRPC_USER_SERVICE_URL = 'localhost:50051';
      process.env.GRPC_TLS_CA_CERT_PATH = '/fake/ca.pem';
      process.env.GRPC_TLS_CLIENT_CERT_PATH = '/fake/client.pem';
      process.env.GRPC_TLS_CLIENT_KEY_PATH = '/fake/key.pem';

      const grpcConfig = require('../../src/config/grpc');
      const client = grpcConfig.getUserServiceClient();
      expect(client).toBeDefined();

      const response = await grpcConfig.grpcCall('someMethod', { req: 1 });
      expect(response.ok).toBe(true);

      await expect(grpcConfig.grpcCall('failMethod', { req: 1 })).rejects.toThrow('grpc error');
    });
  });

  describe('passport.js', () => {
    test('configurePassport registers google and github strategies', () => {
      process.env.GOOGLE_CLIENT_ID = 'gid';
      process.env.GOOGLE_CLIENT_SECRET = 'gsecret';
      process.env.GOOGLE_CALLBACK_URL = 'http://localhost/auth/google/callback';
      process.env.GITHUB_CLIENT_ID = 'ghid';
      process.env.GITHUB_CLIENT_SECRET = 'ghsecret';
      process.env.GITHUB_CALLBACK_URL = 'http://localhost/auth/github/callback';

      const passportSpy = jest.spyOn(passport, 'use');
      const { configurePassport } = require('../../src/config/passport');
      configurePassport();
      expect(passportSpy).toHaveBeenCalledTimes(2);
    });
  });
});
