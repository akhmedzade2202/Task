const { slidingWindowRateLimit, recordFailedAttempt, clearAttempts } = require('../../src/middleware/rateLimiter');

const mockRedis = {
  get: jest.fn(),
  set: jest.fn().mockResolvedValue('OK'),
  del: jest.fn().mockResolvedValue(1),
  zadd: jest.fn().mockResolvedValue(1),
  zremrangebyscore: jest.fn().mockResolvedValue(0),
  zcard: jest.fn().mockResolvedValue(0),
  expire: jest.fn().mockResolvedValue(1),
  ttl: jest.fn().mockResolvedValue(900),
};

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => mockRedis }));
jest.mock('../../src/utils/logger', () => ({ warn: jest.fn(), error: jest.fn(), info: jest.fn() }));

process.env.RATE_LIMIT_LOGIN_MAX_ATTEMPTS = '5';
process.env.RATE_LIMIT_LOGIN_WINDOW_MS = '900000';

function mockReq(overrides = {}) {
  return {
    ip: '127.0.0.1',
    body: { email: 'test@test.com' },
    rateLimitKey: 'attempts:login:test@test.com',
    lockKey: 'lock:login:test@test.com',
    rateLimitNow: Date.now(),
    ...overrides,
  };
}

describe('slidingWindowRateLimit', () => {
  beforeEach(() => jest.clearAllMocks());

  test('allows request when not locked and under limit', async () => {
    mockRedis.get.mockResolvedValue(null); // no lock
    mockRedis.zcard.mockResolvedValue(0);  // 0 attempts

    const req = mockReq();
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();

    await slidingWindowRateLimit(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  test('blocks request when locked', async () => {
    mockRedis.get.mockResolvedValue('1'); // locked
    mockRedis.ttl.mockResolvedValue(540);

    const req = mockReq();
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();

    await slidingWindowRateLimit(req, res, next);
    expect(res.status).toHaveBeenCalledWith(429);
    expect(next).not.toHaveBeenCalled();
  });

  test('locks account after 5 failed attempts', async () => {
    mockRedis.get.mockResolvedValue(null); // no lock
    mockRedis.zcard.mockResolvedValue(5);  // max attempts reached

    const req = mockReq();
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();

    await slidingWindowRateLimit(req, res, next);
    expect(res.status).toHaveBeenCalledWith(429);
    expect(mockRedis.set).toHaveBeenCalledWith(
      expect.stringContaining('lock:'),
      '1',
      'EX',
      900 // 15 minutes
    );
    expect(next).not.toHaveBeenCalled();
  });

  test('allows request when under limit (4 attempts)', async () => {
    mockRedis.get.mockResolvedValue(null);
    mockRedis.zcard.mockResolvedValue(4);

    const req = mockReq();
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();

    await slidingWindowRateLimit(req, res, next);
    expect(next).toHaveBeenCalled();
  });
});

describe('recordFailedAttempt', () => {
  beforeEach(() => jest.clearAllMocks());

  test('adds score to sorted set', async () => {
    const req = mockReq();
    await recordFailedAttempt(req);
    expect(mockRedis.zadd).toHaveBeenCalledWith(
      req.rateLimitKey,
      expect.any(Number),
      expect.any(String)
    );
  });

  test('does nothing without rateLimitKey', async () => {
    const req = { body: {}, ip: '127.0.0.1' }; // no rateLimitKey property
    await recordFailedAttempt(req);
    expect(mockRedis.zadd).not.toHaveBeenCalled();
  });
});

describe('clearAttempts', () => {
  test('deletes rate limit keys', async () => {
    const req = mockReq();
    await clearAttempts(req);
    expect(mockRedis.del).toHaveBeenCalledWith(req.rateLimitKey, req.lockKey);
  });
});
