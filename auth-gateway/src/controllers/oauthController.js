const passport = require('passport');
const crypto = require('crypto');
const { generateTokenPair } = require('../services/tokenService');
const { publishAuthEvent } = require('../config/kafka');
const { getRedisClient } = require('../config/redis');
const logger = require('../utils/logger');

const STATE_PREFIX = 'oauth:state:';
const STATE_TTL = 600; // 10 minutes

// Generate CSRF state and store in Redis
async function generateState() {
  const state = crypto.randomBytes(32).toString('hex');
  const redis = getRedisClient();
  await redis.set(`${STATE_PREFIX}${state}`, '1', 'EX', STATE_TTL);
  return state;
}

// Validate and consume CSRF state
async function validateState(state) {
  if (!state) return false;
  const redis = getRedisClient();
  const key = `${STATE_PREFIX}${state}`;
  const val = await redis.get(key);
  if (!val) return false;
  await redis.del(key); // one-time use
  return true;
}

// GET /auth/google — redirect with state
async function googleLogin(req, res, next) {
  const state = await generateState();
  passport.authenticate('google', {
    scope: ['profile', 'email'],
    state,
  })(req, res, next);
}

// GET /auth/google/callback
async function googleCallback(req, res, next) {
  const { state } = req.query;
  const valid = await validateState(state);
  if (!valid) {
    logger.warn('Google OAuth CSRF state invalid', { ip: req.ip });
    return res.status(403).json({ error: 'Invalid state parameter — possible CSRF attack' });
  }

  passport.authenticate('google', { session: false }, async (err, user) => {
    if (err || !user) {
      logger.warn('Google OAuth callback failed', { err: err?.message });
      return res.status(401).json({ error: 'Google authentication failed' });
    }

    const { accessToken, refreshToken } = await generateTokenPair(user.id, user.email, ['user']);
    await publishAuthEvent('LOGIN_SUCCESS', {
      userId: user.id,
      email: user.email,
      provider: 'google',
      ip: req.ip,
    });

    logger.info('Google OAuth success', { userId: user.id });
    return res.status(200).json({ accessToken, refreshToken });
  })(req, res, next);
}

// GET /auth/github — redirect with state
async function githubLogin(req, res, next) {
  const state = await generateState();
  passport.authenticate('github', {
    scope: ['user:email'],
    state,
  })(req, res, next);
}

// GET /auth/github/callback
async function githubCallback(req, res, next) {
  const { state } = req.query;
  const valid = await validateState(state);
  if (!valid) {
    logger.warn('GitHub OAuth CSRF state invalid', { ip: req.ip });
    return res.status(403).json({ error: 'Invalid state parameter — possible CSRF attack' });
  }

  passport.authenticate('github', { session: false }, async (err, user) => {
    if (err || !user) {
      logger.warn('GitHub OAuth callback failed', { err: err?.message });
      return res.status(401).json({ error: 'GitHub authentication failed' });
    }

    const { accessToken, refreshToken } = await generateTokenPair(user.id, user.email, ['user']);
    await publishAuthEvent('LOGIN_SUCCESS', {
      userId: user.id,
      email: user.email,
      provider: 'github',
      ip: req.ip,
    });

    logger.info('GitHub OAuth success', { userId: user.id });
    return res.status(200).json({ accessToken, refreshToken });
  })(req, res, next);
}

module.exports = { googleLogin, googleCallback, githubLogin, githubCallback };
