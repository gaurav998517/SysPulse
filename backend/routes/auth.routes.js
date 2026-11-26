const express = require('express');
const rateLimit = require('express-rate-limit');
const router = express.Router();
const { login, logout, getMe } = require('../controllers/auth.controller');
const { protect } = require('../middleware/auth');

// ─── Strict rate limit on login to prevent brute-force attacks ────────────────
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // max 10 login attempts per IP per window
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many login attempts. Please wait 15 minutes before trying again.',
  },
  skipSuccessfulRequests: true, // Don't count successful logins
});

router.post('/login', loginLimiter, login);
router.post('/logout', protect, logout);
router.get('/me', protect, getMe);

module.exports = router;
