const jwt = require('jsonwebtoken');
const { generateTokenPair, verifyAccessToken, rotateRefreshToken, blacklistAccessToken, isAccessTokenBlacklisted } = require('../../src/services/tokenService');

// Mock Redis
const mockRedis = {
  set: jest.fn().mockResolvedValue('OK'),
  get: jest.fn().mockResolvedValue(null),
  del: jest.fn().mockResolvedValue(1),
  keys: jest.fn().mockResolvedValue([]),
};

jest.mock('../../src/config/redis', () => ({
  getRedisClient: () => mockRedis,
}));

jest.mock('../../src/utils/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}));

// Use test RSA keys (generated at test time using crypto)
const crypto = require('crypto');
let privateKey, publicKey;

beforeAll(() => {
  const { privateKey: pk, publicKey: pub } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  privateKey = pk.export({ type: 'pkcs8', format: 'pem' });
  publicKey = pub.export({ type: 'spki', format: 'pem' });

  const fs = require('fs');
  jest.spyOn(fs, 'readFileSync').mockImplementation((path) => {
    if (path.includes('private')) return Buffer.from(privateKey);
    if (path.includes('public')) return Buffer.from(publicKey);
    return Buffer.from('');
  });

  process.env.JWT_PRIVATE_KEY_PATH = '/fake/private.pem';
  process.env.JWT_PUBLIC_KEY_PATH = '/fake/public.pem';
  process.env.JWT_ACCESS_TTL = '15m';
  process.env.JWT_REFRESH_TTL = '7d';
  process.env.KAFKA_BROKERS = 'localhost:9092';
  process.env.KAFKA_TOPIC_AUTH_EVENTS = 'auth.events';
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Token Generation', () => {
  test('generateTokenPair returns valid access and refresh tokens', async () => {
    const result = await generateTokenPair('user-123', 'test@test.com', ['user']);
    expect(result).toHaveProperty('accessToken');
    expect(result).toHaveProperty('refreshToken');
    expect(typeof result.accessToken).toBe('string');
    expect(typeof result.refreshToken).toBe('string');
    expect(mockRedis.set).toHaveBeenCalledTimes(1);
  });

  test('access token has correct claims', async () => {
    const { accessToken } = await generateTokenPair('user-456', 'a@b.com', ['admin']);
    const decoded = jwt.decode(accessToken);
    expect(decoded.sub).toBe('user-456');
    expect(decoded.email).toBe('a@b.com');
    expect(decoded.roles).toContain('admin');
    expect(decoded.jti).toBeDefined();
    expect(decoded.iss).toBe('auth-gateway');
  });
});

describe('Token Verification', () => {
  test('verifyAccessToken returns payload for valid token', async () => {
    const { accessToken } = await generateTokenPair('user-789', 'c@d.com', ['user']);
    const payload = verifyAccessToken(accessToken);
    expect(payload.sub).toBe('user-789');
    expect(payload.email).toBe('c@d.com');
  });

  test('verifyAccessToken throws for tampered token', async () => {
    const { accessToken } = await generateTokenPair('user-000', 'x@y.com', []);
    expect(() => verifyAccessToken(accessToken + 'tampered')).toThrow();
  });
});

describe('Token Blacklist', () => {
  test('blacklistAccessToken stores jti in Redis', async () => {
    const { accessToken } = await generateTokenPair('user-111', 'bl@test.com', []);
    await blacklistAccessToken(accessToken);
    expect(mockRedis.set).toHaveBeenCalledWith(
      expect.stringContaining('blacklist:access:'),
      '1',
      'EX',
      expect.any(Number)
    );
  });

  test('isAccessTokenBlacklisted returns true when blacklisted', async () => {
    mockRedis.get.mockResolvedValueOnce('1');
    const result = await isAccessTokenBlacklisted('some-jti');
    expect(result).toBe(true);
  });

  test('isAccessTokenBlacklisted returns false when not blacklisted', async () => {
    mockRedis.get.mockResolvedValueOnce(null);
    const result = await isAccessTokenBlacklisted('some-jti');
    expect(result).toBe(false);
  });
});

describe('Refresh Token Rotation', () => {
  test('rotateRefreshToken fails for invalid token', async () => {
    await expect(rotateRefreshToken('invalid-token')).rejects.toThrow('Invalid refresh token');
  });

  test('rotateRefreshToken fails when Redis has no stored token', async () => {
    const { refreshToken } = await generateTokenPair('user-rot', 'rot@test.com', ['user']);
    mockRedis.get.mockResolvedValueOnce(null);
    await expect(rotateRefreshToken(refreshToken)).rejects.toThrow('not found');
  });

  test('rotateRefreshToken issues new tokens and deletes old', async () => {
    mockRedis.get.mockResolvedValueOnce(
      JSON.stringify({ email: 'r@r.com', roles: ['user'], createdAt: Date.now() })
    );
    const { refreshToken } = await generateTokenPair('user-r2', 'r@r.com', ['user']);
    const result = await rotateRefreshToken(refreshToken);
    expect(result).toHaveProperty('accessToken');
    expect(result).toHaveProperty('refreshToken');
    expect(mockRedis.del).toHaveBeenCalled();
  });
});
