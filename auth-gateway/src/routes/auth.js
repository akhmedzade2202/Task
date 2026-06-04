const { Router } = require('express');
const { login, refresh, logout, logoutAll, profile } = require('../controllers/authController');
const { googleLogin, googleCallback, githubLogin, githubCallback } = require('../controllers/oauthController');
const { authenticate } = require('../middleware/auth');
const { slidingWindowRateLimit } = require('../middleware/rateLimiter');

const router = Router();

// Local auth
router.post('/login', slidingWindowRateLimit, login);
router.post('/refresh', refresh);
router.post('/logout', authenticate, logout);
router.post('/logout-all', authenticate, logoutAll);
router.get('/me', authenticate, profile);

// OAuth2 — Google
router.get('/google', googleLogin);
router.get('/google/callback', googleCallback);

// OAuth2 — GitHub
router.get('/github', githubLogin);
router.get('/github/callback', githubCallback);

// Health check
router.get('/health', (req, res) => res.json({ status: 'ok', service: 'auth-gateway' }));

module.exports = router;
