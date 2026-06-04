const {
  generateTokenPair,
  rotateRefreshToken,
  blacklistAccessToken,
  invalidateAllUserTokens,
} = require('../services/tokenService');
const { recordFailedAttempt, clearAttempts } = require('../middleware/rateLimiter');
const { publishAuthEvent } = require('../config/kafka');
const { grpcCall } = require('../config/grpc');
const logger = require('../utils/logger');

// POST /auth/login
async function login(req, res) {
  const { email, password } = req.body;
  const ip = req.ip;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  let user;
  try {
    // Validate credentials via gRPC User Service
    user = await grpcCall('ValidateCredentials', { email, password });
    if (!user || !user.id) throw new Error('Invalid credentials');
  } catch (err) {
    logger.warn('Login failed', { email, ip, reason: err.message });

    await recordFailedAttempt(req);
    await publishAuthEvent('LOGIN_FAILED', { email, ip, reason: err.message });

    return res.status(401).json({ error: 'Invalid email or password' });
  }

  const { accessToken, refreshToken } = await generateTokenPair(user.id, user.email, user.roles);
  await clearAttempts(req);

  await publishAuthEvent('LOGIN_SUCCESS', {
    userId: user.id,
    email: user.email,
    ip,
  });

  logger.info('Login successful', { userId: user.id, email });
  return res.status(200).json({ accessToken, refreshToken });
}

// POST /auth/refresh
async function refresh(req, res) {
  const { refreshToken } = req.body;
  if (!refreshToken) {
    return res.status(400).json({ error: 'Refresh token is required' });
  }

  try {
    const tokens = await rotateRefreshToken(refreshToken);
    await publishAuthEvent('TOKEN_REFRESH', { userId: tokens.userId, ip: req.ip });

    return res.status(200).json({
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    });
  } catch (err) {
    logger.warn('Token refresh failed', { err: err.message, ip: req.ip });
    return res.status(401).json({ error: err.message });
  }
}

// POST /auth/logout
async function logout(req, res) {
  const authHeader = req.headers.authorization;
  const token = authHeader?.slice(7);

  if (token) {
    await blacklistAccessToken(token);
  }

  await publishAuthEvent('LOGOUT', {
    userId: req.user?.id,
    ip: req.ip,
  });

  logger.info('Logout', { userId: req.user?.id });
  return res.status(200).json({ message: 'Logged out successfully' });
}

// POST /auth/logout-all
async function logoutAll(req, res) {
  const authHeader = req.headers.authorization;
  const token = authHeader?.slice(7);

  if (token) await blacklistAccessToken(token);
  await invalidateAllUserTokens(req.user.id);

  await publishAuthEvent('LOGOUT', {
    userId: req.user.id,
    ip: req.ip,
    allSessions: true,
  });

  return res.status(200).json({ message: 'All sessions terminated' });
}

// GET /auth/me
async function profile(req, res) {
  return res.status(200).json({ user: req.user });
}

module.exports = { login, refresh, logout, logoutAll, profile };
