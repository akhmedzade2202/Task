const { verifyAccessToken, isAccessTokenBlacklisted } = require('../services/tokenService');
const logger = require('../utils/logger');

async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid Authorization header' });
  }

  const token = authHeader.slice(7);

  try {
    const payload = verifyAccessToken(token);

    // Check blacklist
    const blacklisted = await isAccessTokenBlacklisted(payload.jti);
    if (blacklisted) {
      logger.warn('Blacklisted token used', { jti: payload.jti, userId: payload.sub });
      return res.status(401).json({ error: 'Token has been revoked' });
    }

    req.user = {
      id: payload.sub,
      email: payload.email,
      roles: payload.roles || [],
      jti: payload.jti,
    };

    next();
  } catch (err) {
    logger.warn('Token verification failed', { err: err.message });
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    const hasRole = roles.some(r => req.user.roles.includes(r));
    if (!hasRole) return res.status(403).json({ error: 'Insufficient permissions' });
    next();
  };
}

module.exports = { authenticate, requireRole };
