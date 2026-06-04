const jwt = require('jsonwebtoken');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { getRedisClient } = require('../config/redis');
const logger = require('../utils/logger');

let _privateKey = null;
let _publicKey = null;

function getPrivateKey() {
  if (!_privateKey) _privateKey = fs.readFileSync(process.env.JWT_PRIVATE_KEY_PATH);
  return _privateKey;
}

function getPublicKey() {
  if (!_publicKey) _publicKey = fs.readFileSync(process.env.JWT_PUBLIC_KEY_PATH);
  return _publicKey;
}

// Redis key helpers
const ACCESS_BLACKLIST_PREFIX = 'blacklist:access:';
const REFRESH_TOKEN_PREFIX = 'refresh:';

async function generateTokenPair(userId, email, roles = []) {
  const jti = uuidv4(); // unique JWT ID for access token
  const refreshTokenId = uuidv4();

  const accessToken = jwt.sign(
    { sub: userId, email, roles, jti },
    getPrivateKey(),
    {
      algorithm: 'RS256',
      expiresIn: process.env.JWT_ACCESS_TTL || '15m',
      issuer: 'auth-gateway',
      audience: 'internal-services',
    }
  );

  const refreshToken = jwt.sign(
    { sub: userId, tokenId: refreshTokenId },
    getPrivateKey(),
    {
      algorithm: 'RS256',
      expiresIn: process.env.JWT_REFRESH_TTL || '7d',
      issuer: 'auth-gateway',
    }
  );

  // Store refresh token in Redis (7 days = 604800s)
  const redis = getRedisClient();
  await redis.set(
    `${REFRESH_TOKEN_PREFIX}${userId}:${refreshTokenId}`,
    JSON.stringify({ userId, email, roles, createdAt: Date.now() }),
    'EX',
    7 * 24 * 60 * 60
  );

  logger.info('Token pair generated', { userId });
  return { accessToken, refreshToken, refreshTokenId };
}

function verifyAccessToken(token) {
  return jwt.verify(token, getPublicKey(), {
    algorithms: ['RS256'],
    issuer: 'auth-gateway',
    audience: 'internal-services',
  });
}

function verifyRefreshToken(token) {
  return jwt.verify(token, getPublicKey(), {
    algorithms: ['RS256'],
    issuer: 'auth-gateway',
  });
}

async function blacklistAccessToken(token) {
  try {
    const decoded = jwt.decode(token);
    if (!decoded || !decoded.jti || !decoded.exp) return;

    const ttl = decoded.exp - Math.floor(Date.now() / 1000);
    if (ttl > 0) {
      const redis = getRedisClient();
      await redis.set(`${ACCESS_BLACKLIST_PREFIX}${decoded.jti}`, '1', 'EX', ttl);
      logger.info('Access token blacklisted', { jti: decoded.jti });
    }
  } catch (err) {
    logger.warn('Failed to blacklist access token', { err: err.message });
  }
}

async function isAccessTokenBlacklisted(jti) {
  const redis = getRedisClient();
  const result = await redis.get(`${ACCESS_BLACKLIST_PREFIX}${jti}`);
  return result !== null;
}

// Refresh Token Rotation
async function rotateRefreshToken(oldRefreshToken) {
  let decoded;
  try {
    decoded = verifyRefreshToken(oldRefreshToken);
  } catch {
    throw new Error('Invalid refresh token');
  }

  const { sub: userId, tokenId } = decoded;
  const redis = getRedisClient();
  const key = `${REFRESH_TOKEN_PREFIX}${userId}:${tokenId}`;

  const stored = await redis.get(key);
  if (!stored) {
    throw new Error('Refresh token not found or already used');
  }

  const { email, roles } = JSON.parse(stored);

  // Invalidate old refresh token (rotation)
  await redis.del(key);
  logger.info('Old refresh token invalidated', { userId, tokenId });

  // Issue new token pair
  return generateTokenPair(userId, email, roles);
}

async function invalidateAllUserTokens(userId) {
  const redis = getRedisClient();
  const pattern = `${REFRESH_TOKEN_PREFIX}${userId}:*`;
  const keys = await redis.keys(pattern);
  if (keys.length > 0) {
    await redis.del(...keys);
    logger.info('All refresh tokens invalidated', { userId, count: keys.length });
  }
}

module.exports = {
  generateTokenPair,
  verifyAccessToken,
  verifyRefreshToken,
  blacklistAccessToken,
  isAccessTokenBlacklisted,
  rotateRefreshToken,
  invalidateAllUserTokens,
};
