const passport = require('passport');
const oauthController = require('../../src/controllers/oauthController');
const tokenService = require('../../src/services/tokenService');
const kafka = require('../../src/config/kafka');

// Mock Redis
const mockRedis = {
  set: jest.fn().mockResolvedValue('OK'),
  get: jest.fn().mockResolvedValue(null),
  del: jest.fn().mockResolvedValue(1),
};

jest.mock('../../src/config/redis', () => ({
  getRedisClient: () => mockRedis,
}));

// Mock Kafka
jest.mock('../../src/config/kafka', () => ({
  publishAuthEvent: jest.fn().mockResolvedValue(undefined),
}));

// Mock token service
jest.mock('../../src/services/tokenService', () => ({
  generateTokenPair: jest.fn().mockResolvedValue({
    accessToken: 'mock-access',
    refreshToken: 'mock-refresh',
  }),
}));

// Mock Logger
jest.mock('../../src/utils/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}));

describe('OAuth Controller Unit Tests', () => {
  let req, res, next;

  beforeEach(() => {
    jest.clearAllMocks();
    req = {
      ip: '127.0.0.1',
      query: {},
    };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      send: jest.fn().mockReturnThis(),
    };
    next = jest.fn();
  });

  describe('googleLogin', () => {
    test('generates state, stores in Redis, and initiates authentication', async () => {
      const authSpy = jest.spyOn(passport, 'authenticate').mockImplementation((strategy, options) => {
        expect(strategy).toBe('google');
        expect(options.state).toBeDefined();
        return (req, res, next) => {};
      });

      await oauthController.googleLogin(req, res, next);

      expect(mockRedis.set).toHaveBeenCalledWith(
        expect.stringContaining('oauth:state:'),
        '1',
        'EX',
        600
      );
      expect(authSpy).toHaveBeenCalled();
    });
  });

  describe('googleCallback', () => {
    test('returns 403 if state parameter is missing or invalid', async () => {
      req.query.state = 'invalid-state';
      mockRedis.get.mockResolvedValueOnce(null); // not found in Redis

      await oauthController.googleCallback(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({ error: expect.stringContaining('Invalid state') });
    });

    test('returns 401 if Google authentication fails', async () => {
      req.query.state = 'valid-state';
      mockRedis.get.mockResolvedValueOnce('1');

      let resolvePromise;
      const jsonCalled = new Promise((resolve) => {
        resolvePromise = resolve;
      });
      res.json.mockImplementationOnce((data) => {
        resolvePromise();
      });

      // Mock passport authenticate to call callback with error
      jest.spyOn(passport, 'authenticate').mockImplementation((strategy, options, callback) => {
        return (req, res, next) => {
          callback(new Error('Auth failed'), null);
        };
      });

      await oauthController.googleCallback(req, res, next);
      await jsonCalled;

      expect(mockRedis.del).toHaveBeenCalledWith('oauth:state:valid-state');
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ error: 'Google authentication failed' });
    });

    test('generates tokens, publishes event, and returns 200 on success', async () => {
      req.query.state = 'valid-state';
      mockRedis.get.mockResolvedValueOnce('1');

      let resolvePromise;
      const jsonCalled = new Promise((resolve) => {
        resolvePromise = resolve;
      });
      res.json.mockImplementationOnce((data) => {
        resolvePromise();
      });

      const mockUser = { id: 'google:123', email: 'g@test.com' };
      jest.spyOn(passport, 'authenticate').mockImplementation((strategy, options, callback) => {
        return (req, res, next) => {
          callback(null, mockUser);
        };
      });

      await oauthController.googleCallback(req, res, next);
      await jsonCalled;

      expect(mockRedis.del).toHaveBeenCalledWith('oauth:state:valid-state');
      expect(tokenService.generateTokenPair).toHaveBeenCalledWith('google:123', 'g@test.com', ['user']);
      expect(kafka.publishAuthEvent).toHaveBeenCalledWith('LOGIN_SUCCESS', expect.objectContaining({
        userId: 'google:123',
        email: 'g@test.com',
        provider: 'google',
      }));
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        accessToken: 'mock-access',
        refreshToken: 'mock-refresh',
      });
    });
  });

  describe('githubLogin', () => {
    test('generates state, stores in Redis, and initiates authentication', async () => {
      const authSpy = jest.spyOn(passport, 'authenticate').mockImplementation((strategy, options) => {
        expect(strategy).toBe('github');
        expect(options.state).toBeDefined();
        return (req, res, next) => {};
      });

      await oauthController.githubLogin(req, res, next);

      expect(mockRedis.set).toHaveBeenCalledWith(
        expect.stringContaining('oauth:state:'),
        '1',
        'EX',
        600
      );
      expect(authSpy).toHaveBeenCalled();
    });
  });

  describe('githubCallback', () => {
    test('returns 403 if state parameter is missing or invalid', async () => {
      req.query.state = 'invalid-state';
      mockRedis.get.mockResolvedValueOnce(null);

      await oauthController.githubCallback(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({ error: expect.stringContaining('Invalid state') });
    });

    test('returns 401 if GitHub authentication fails', async () => {
      req.query.state = 'valid-state';
      mockRedis.get.mockResolvedValueOnce('1');

      let resolvePromise;
      const jsonCalled = new Promise((resolve) => {
        resolvePromise = resolve;
      });
      res.json.mockImplementationOnce((data) => {
        resolvePromise();
      });

      jest.spyOn(passport, 'authenticate').mockImplementation((strategy, options, callback) => {
        return (req, res, next) => {
          callback(null, null); // user is null
        };
      });

      await oauthController.githubCallback(req, res, next);
      await jsonCalled;

      expect(mockRedis.del).toHaveBeenCalledWith('oauth:state:valid-state');
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ error: 'GitHub authentication failed' });
    });

    test('generates tokens, publishes event, and returns 200 on success', async () => {
      req.query.state = 'valid-state';
      mockRedis.get.mockResolvedValueOnce('1');

      let resolvePromise;
      const jsonCalled = new Promise((resolve) => {
        resolvePromise = resolve;
      });
      res.json.mockImplementationOnce((data) => {
        resolvePromise();
      });

      const mockUser = { id: 'github:456', email: 'gh@test.com' };
      jest.spyOn(passport, 'authenticate').mockImplementation((strategy, options, callback) => {
        return (req, res, next) => {
          callback(null, mockUser);
        };
      });

      await oauthController.githubCallback(req, res, next);
      await jsonCalled;

      expect(mockRedis.del).toHaveBeenCalledWith('oauth:state:valid-state');
      expect(tokenService.generateTokenPair).toHaveBeenCalledWith('github:456', 'gh@test.com', ['user']);
      expect(kafka.publishAuthEvent).toHaveBeenCalledWith('LOGIN_SUCCESS', expect.objectContaining({
        userId: 'github:456',
        email: 'gh@test.com',
        provider: 'github',
      }));
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        accessToken: 'mock-access',
        refreshToken: 'mock-refresh',
      });
    });
  });
});
