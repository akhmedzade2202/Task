/**
 * Integration tests for Auth Gateway endpoints.
 * Uses supertest against the Express app with mocked dependencies.
 */
const request = require('supertest');

// ── Environment setup ────────────────────────────────────────────────────────
process.env.NODE_ENV = 'test';
process.env.PORT = '3001';
process.env.JWT_PRIVATE_KEY_PATH = '/fake/private.pem';
process.env.JWT_PUBLIC_KEY_PATH = '/fake/public.pem';
process.env.JWT_ACCESS_TTL = '15m';
process.env.JWT_REFRESH_TTL = '7d';
process.env.REDIS_HOST = 'localhost';
process.env.REDIS_PORT = '6379';
process.env.KAFKA_BROKERS = 'localhost:9092';
process.env.KAFKA_TOPIC_AUTH_EVENTS = 'auth.events';
process.env.KAFKA_CLIENT_ID = 'auth-gateway-test';
process.env.GOOGLE_CLIENT_ID = 'google-test-id';
process.env.GOOGLE_CLIENT_SECRET = 'google-secret';
process.env.GOOGLE_CALLBACK_URL = 'http://localhost:3001/auth/google/callback';
process.env.GITHUB_CLIENT_ID = 'github-test-id';
process.env.GITHUB_CLIENT_SECRET = 'github-secret';
process.env.GITHUB_CALLBACK_URL = 'http://localhost:3001/auth/github/callback';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.GRPC_USER_SERVICE_URL = 'localhost:50051';
process.env.GRPC_TLS_CA_CERT_PATH = '/fake/ca.pem';
process.env.GRPC_TLS_CLIENT_CERT_PATH = '/fake/client.pem';
process.env.GRPC_TLS_CLIENT_KEY_PATH = '/fake/client-key.pem';

// ── Mocks ─────────────────────────────────────────────────────────────────────
const crypto = require('crypto');
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const pubPem = publicKey.export({ type: 'spki', format: 'pem' });

const fs = require('fs');
jest.spyOn(fs, 'readFileSync').mockImplementation((path) => {
  if (typeof path === 'string' && path.includes('private')) return Buffer.from(privPem);
  if (typeof path === 'string' && path.includes('public')) return Buffer.from(pubPem);
  return Buffer.from('cert-placeholder');
});

const mockRedis = {
  get: jest.fn().mockResolvedValue(null),
  set: jest.fn().mockResolvedValue('OK'),
  del: jest.fn().mockResolvedValue(1),
  keys: jest.fn().mockResolvedValue([]),
  zadd: jest.fn().mockResolvedValue(1),
  zremrangebyscore: jest.fn().mockResolvedValue(0),
  zcard: jest.fn().mockResolvedValue(0),
  expire: jest.fn().mockResolvedValue(1),
  ttl: jest.fn().mockResolvedValue(900),
  on: jest.fn(),
};

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => mockRedis }));
jest.mock('../../src/config/kafka', () => ({
  publishAuthEvent: jest.fn().mockResolvedValue(undefined),
  disconnectProducer: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../src/config/grpc', () => ({
  grpcCall: jest.fn(),
  getUserServiceClient: jest.fn(),
}));
jest.mock('../../src/utils/logger', () => ({
  info: jest.fn(), warn: jest.fn(), error: jest.fn(),
}));

const { grpcCall } = require('../../src/config/grpc');
const app = require('../../src/index');

// ── Tests ─────────────────────────────────────────────────────────────────────
describe('GET /auth/health', () => {
  test('returns 200 OK', async () => {
    const res = await request(app).get('/auth/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });
});

describe('POST /auth/login', () => {
  beforeEach(() => jest.clearAllMocks());

  test('returns 400 when body is missing', async () => {
    const res = await request(app).post('/auth/login').send({});
    expect(res.status).toBe(400);
  });

  test('returns 401 for invalid credentials', async () => {
    grpcCall.mockRejectedValueOnce(new Error('Invalid credentials'));

    const res = await request(app).post('/auth/login').send({
      email: 'bad@user.com',
      password: 'wrongpass',
    });
    expect(res.status).toBe(401);
  });

  test('returns tokens on successful login', async () => {
    grpcCall.mockResolvedValueOnce({
      id: 'user-abc',
      email: 'ok@user.com',
      roles: ['user'],
    });

    const res = await request(app).post('/auth/login').send({
      email: 'ok@user.com',
      password: 'correctpass',
    });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('accessToken');
    expect(res.body).toHaveProperty('refreshToken');
  });
});

describe('POST /auth/refresh', () => {
  test('returns 400 when refresh token missing', async () => {
    const res = await request(app).post('/auth/refresh').send({});
    expect(res.status).toBe(400);
  });

  test('returns 401 for invalid refresh token', async () => {
    const res = await request(app).post('/auth/refresh').send({
      refreshToken: 'invalid.token.here',
    });
    expect(res.status).toBe(401);
  });
});

describe('GET /auth/me', () => {
  test('returns 401 without token', async () => {
    const res = await request(app).get('/auth/me');
    expect(res.status).toBe(401);
  });

  test('returns 401 with invalid token', async () => {
    const res = await request(app)
      .get('/auth/me')
      .set('Authorization', 'Bearer invalid-token');
    expect(res.status).toBe(401);
  });
});

describe('POST /auth/logout', () => {
  test('returns 401 without authentication', async () => {
    const res = await request(app).post('/auth/logout');
    expect(res.status).toBe(401);
  });
});
