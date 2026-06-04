const request = require('supertest');

// ── Env setup ────────────────────────────────────────────────────────────────
process.env.NODE_ENV = 'test';
process.env.JWT_PRIVATE_KEY_PATH = '/fake/private.pem';
process.env.JWT_PUBLIC_KEY_PATH = '/fake/public.pem';
process.env.JWT_ACCESS_TTL = '15m';
process.env.JWT_REFRESH_TTL = '7d';
process.env.REDIS_HOST = 'localhost';
process.env.REDIS_PORT = '6379';
process.env.KAFKA_BROKERS = 'localhost:9092';
process.env.KAFKA_TOPIC_AUTH_EVENTS = 'auth.events';
process.env.KAFKA_CLIENT_ID = 'test';
process.env.GOOGLE_CLIENT_ID = 'gid';
process.env.GOOGLE_CLIENT_SECRET = 'gsecret';
process.env.GOOGLE_CALLBACK_URL = 'http://localhost/auth/google/callback';
process.env.GITHUB_CLIENT_ID = 'ghid';
process.env.GITHUB_CLIENT_SECRET = 'ghsecret';
process.env.GITHUB_CALLBACK_URL = 'http://localhost/auth/github/callback';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.GRPC_USER_SERVICE_URL = 'localhost:50051';
process.env.GRPC_TLS_CA_CERT_PATH = '/fake/ca.pem';
process.env.GRPC_TLS_CLIENT_CERT_PATH = '/fake/client.pem';
process.env.GRPC_TLS_CLIENT_KEY_PATH = '/fake/key.pem';

const crypto = require('crypto');
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const pubPem = publicKey.export({ type: 'spki', format: 'pem' });

const fs = require('fs');
jest.spyOn(fs, 'readFileSync').mockImplementation((path) => {
  if (typeof path === 'string' && path.includes('private')) return Buffer.from(privPem);
  if (typeof path === 'string' && path.includes('public')) return Buffer.from(pubPem);
  return Buffer.from('cert');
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
const { publishAuthEvent } = require('../../src/config/kafka');
const tokenService = require('../../src/services/tokenService');
const app = require('../../src/index');

describe('Full auth flow', () => {
  beforeEach(() => jest.clearAllMocks());

  test('login → refresh → logout full cycle', async () => {
    grpcCall.mockResolvedValueOnce({ id: 'u1', email: 'u@test.com', roles: ['user'] });
    const loginRes = await request(app)
      .post('/auth/login')
      .send({ email: 'u@test.com', password: 'pass' });

    expect(loginRes.status).toBe(200);
    const { accessToken, refreshToken } = loginRes.body;
    expect(accessToken).toBeTruthy();
    expect(refreshToken).toBeTruthy();

    mockRedis.get.mockResolvedValueOnce(null); // not blacklisted
    const meRes = await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe('u@test.com');

    mockRedis.get.mockResolvedValueOnce(
      JSON.stringify({ email: 'u@test.com', roles: ['user'], createdAt: Date.now() })
    );
    const refreshRes = await request(app)
      .post('/auth/refresh')
      .send({ refreshToken });
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.accessToken).toBeTruthy();

    const newToken = refreshRes.body.accessToken;
    mockRedis.get.mockResolvedValueOnce(null);
    const logoutRes = await request(app)
      .post('/auth/logout')
      .set('Authorization', `Bearer ${newToken}`);
    expect(logoutRes.status).toBe(200);
    expect(publishAuthEvent).toHaveBeenCalledWith('LOGOUT', expect.any(Object));
  });

  test('blacklisted token is rejected on /me', async () => {
    const { accessToken } = await tokenService.generateTokenPair('u2', 'x@y.com', []);
    mockRedis.get.mockResolvedValueOnce('1'); // blacklisted
    const res = await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(res.status).toBe(401);
    expect(res.body.error).toContain('revoked');
  });

  test('login publishes LOGIN_SUCCESS event to kafka', async () => {
    grpcCall.mockResolvedValueOnce({ id: 'u3', email: 'e@e.com', roles: [] });
    await request(app).post('/auth/login').send({ email: 'e@e.com', password: 'p' });
    expect(publishAuthEvent).toHaveBeenCalledWith('LOGIN_SUCCESS', expect.objectContaining({
      userId: 'u3',
    }));
  });

  test('failed login publishes LOGIN_FAILED event', async () => {
    grpcCall.mockRejectedValueOnce(new Error('bad creds'));
    await request(app).post('/auth/login').send({ email: 'bad@bad.com', password: 'x' });
    expect(publishAuthEvent).toHaveBeenCalledWith('LOGIN_FAILED', expect.objectContaining({
      email: 'bad@bad.com',
    }));
  });

  test('logout-all invalidates all sessions', async () => {
    const { accessToken } = await tokenService.generateTokenPair('u-all', 'a@a.com', []);
    mockRedis.get.mockResolvedValueOnce(null);
    mockRedis.keys.mockResolvedValueOnce(['refresh:u-all:token1', 'refresh:u-all:token2']);
    const res = await request(app)
      .post('/auth/logout-all')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(res.status).toBe(200);
  });

  test('GET /auth/me returns 401 for malformed bearer', async () => {
    const res = await request(app)
      .get('/auth/me')
      .set('Authorization', 'NotBearer token');
    expect(res.status).toBe(401);
  });
});

describe('Rate limiting integration', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('returns 429 when account is locked in redis', async () => {
    // Lock key check returns '1' (locked)
    mockRedis.get.mockResolvedValue('1');
    mockRedis.ttl.mockResolvedValue(540);

    const res = await request(app)
      .post('/auth/login')
      .send({ email: 'locked@test.com', password: 'x' });

    expect(res.status).toBe(429);
    expect(res.body).toHaveProperty('retryAfter');
  });

  test('records failed attempt after bad login', async () => {
    mockRedis.get.mockResolvedValue(null); // not locked
    mockRedis.zcard.mockResolvedValue(2);  // 2 prior attempts
    grpcCall.mockRejectedValueOnce(new Error('bad creds'));

    await request(app).post('/auth/login').send({ email: 'fail@test.com', password: 'bad' });
    expect(mockRedis.zadd).toHaveBeenCalled();
  });
});
