const { getRedisClient } = require('../config/redis');
const logger = require('../utils/logger');

const MAX_ATTEMPTS = parseInt(process.env.RATE_LIMIT_LOGIN_MAX_ATTEMPTS, 10) || 5;
const WINDOW_MS = parseInt(process.env.RATE_LIMIT_LOGIN_WINDOW_MS, 10) || 15 * 60 * 1000;
const LOCK_DURATION_S = 15 * 60; // 15 minutes in seconds

const LOCK_PREFIX = 'lock:login:';
const ATTEMPTS_PREFIX = 'attempts:login:';

// Sliding Window rate limiter for login endpoint
async function slidingWindowRateLimit(req, res, next) {
  const redis = getRedisClient();
  const ip = req.ip || req.connection.remoteAddress;
  const userId = req.body?.email || ip;
  const key = `${ATTEMPTS_PREFIX}${userId}`;
  const lockKey = `${LOCK_PREFIX}${userId}`;
  const now = Date.now();
  const windowStart = now - WINDOW_MS;

  try {
    // Check if already locked
    const locked = await redis.get(lockKey);
    if (locked) {
      const ttl = await redis.ttl(lockKey);
      logger.warn('Account locked — rate limit', { userId, ip, ttlSeconds: ttl });
      return res.status(429).json({
        error: 'Too many failed attempts. Account locked.',
        retryAfter: ttl,
      });
    }

    // Sliding window: remove entries outside the window
    await redis.zremrangebyscore(key, '-inf', windowStart);

    // Count current attempts in window
    const attempts = await redis.zcard(key);

    if (attempts >= MAX_ATTEMPTS) {
      // Lock the account for LOCK_DURATION_S
      await redis.set(lockKey, '1', 'EX', LOCK_DURATION_S);
      await redis.del(key);

      logger.warn('Login rate limit exceeded — locking', { userId, ip });
      return res.status(429).json({
        error: 'Too many failed attempts. Account locked for 15 minutes.',
        retryAfter: LOCK_DURATION_S,
      });
    }

    // Attach helpers to request for post-auth use
    req.rateLimitKey = key;
    req.lockKey = lockKey;
    req.rateLimitNow = now;
    next();
  } catch (err) {
    logger.error('Rate limit check failed', { err: err.message });
    next(); // Fail open — don't block on Redis errors
  }
}

// Call after a FAILED login attempt
async function recordFailedAttempt(req) {
  const key = req && req.rateLimitKey;
  if (!key) return;
  const redis = getRedisClient();
  const now = (req && req.rateLimitNow) || Date.now();
  const windowS = WINDOW_MS / 1000;

  await redis.zadd(key, now, `${now}-${Math.random()}`);
  await redis.expire(key, windowS);
}

// Call after a SUCCESSFUL login — clear attempts
async function clearAttempts(req) {
  if (!req || !req.rateLimitKey) return;
  const redis = getRedisClient();
  await redis.del(req.rateLimitKey, req.lockKey);
}

// General API rate limiter (IP-based)
function createGeneralRateLimiter(windowMs = 60000, max = 100) {
  const counts = new Map(); // In-memory fallback; Redis preferred via rate-limit-redis in prod
  return (req, res, next) => {
    const ip = req.ip;
    const now = Date.now();
    const windowStart = now - windowMs;

    if (!counts.has(ip)) counts.set(ip, []);
    const requests = counts.get(ip).filter(t => t > windowStart);
    requests.push(now);
    counts.set(ip, requests);

    if (requests.length > max) {
      return res.status(429).json({ error: 'Rate limit exceeded' });
    }
    next();
  };
}

module.exports = { slidingWindowRateLimit, recordFailedAttempt, clearAttempts, createGeneralRateLimiter };
