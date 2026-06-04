const crypto = require('crypto');

// Generate test RSA keys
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
  on: jest.fn(),
};

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => mockRedis }));
jest.mock('../../src/utils/logger', () => ({
  info: jest.fn(), warn: jest.fn(), error: jest.fn(),
}));

process.env.JWT_PRIVATE_KEY_PATH = '/fake/private.pem';
process.env.JWT_PUBLIC_KEY_PATH = '/fake/public.pem';
process.env.JWT_ACCESS_TTL = '15m';
process.env.JWT_REFRESH_TTL = '7d';

const { authenticate, requireRole } = require('../../src/middleware/auth');
const tokenService = require('../../src/services/tokenService');

function mockRes() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

describe('authenticate middleware', () => {
  beforeEach(() => jest.clearAllMocks());

  test('passes with valid non-blacklisted token', async () => {
    const { accessToken } = await tokenService.generateTokenPair('u1', 'a@a.com', ['user']);
    mockRedis.get.mockResolvedValueOnce(null); // not blacklisted

    const req = { headers: { authorization: `Bearer ${accessToken}` } };
    const res = mockRes();
    const next = jest.fn();

    await authenticate(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(req.user.email).toBe('a@a.com');
    expect(req.user.roles).toContain('user');
  });

  test('rejects missing Authorization header', async () => {
    const req = { headers: {} };
    const res = mockRes();
    const next = jest.fn();

    await authenticate(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  test('rejects non-Bearer scheme', async () => {
    const req = { headers: { authorization: 'Basic dXNlcjpwYXNz' } };
    const res = mockRes();
    const next = jest.fn();

    await authenticate(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  test('rejects blacklisted token', async () => {
    const { accessToken } = await tokenService.generateTokenPair('u2', 'b@b.com', []);
    mockRedis.get.mockResolvedValueOnce('1'); // blacklisted

    const req = { headers: { authorization: `Bearer ${accessToken}` } };
    const res = mockRes();
    const next = jest.fn();

    await authenticate(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: expect.stringContaining('revoked') }));
  });

  test('rejects completely invalid token', async () => {
    const req = { headers: { authorization: 'Bearer not.a.jwt' } };
    const res = mockRes();
    const next = jest.fn();

    await authenticate(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
  });
});

describe('requireRole middleware', () => {
  test('allows user with required role', () => {
    const req = { user: { roles: ['admin', 'user'] } };
    const res = mockRes();
    const next = jest.fn();

    requireRole('admin')(req, res, next);
    expect(next).toHaveBeenCalled();
  });

  test('rejects user without required role', () => {
    const req = { user: { roles: ['user'] } };
    const res = mockRes();
    const next = jest.fn();

    requireRole('admin')(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
  });

  test('rejects unauthenticated request', () => {
    const req = {};
    const res = mockRes();
    const next = jest.fn();

    requireRole('admin')(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  test('allows any of multiple roles', () => {
    const req = { user: { roles: ['moderator'] } };
    const res = mockRes();
    const next = jest.fn();

    requireRole('admin', 'moderator')(req, res, next);
    expect(next).toHaveBeenCalled();
  });
});
