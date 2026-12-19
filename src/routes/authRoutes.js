const express = require('express');
const router = express.Router();
const { verifyPassword, updatePassword, generateToken, generateWsToken, requireAuth } = require('../auth');

// Simple in-memory login rate limiter (max 10 attempts per 15 mins per IP)
const loginAttempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;

function loginRateLimiter(req, res, next) {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const entry = loginAttempts.get(ip);

  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return next();
  }

  if (entry.count >= MAX_ATTEMPTS) {
    const retrySecs = Math.ceil((entry.resetAt - now) / 1000);
    res.setHeader('Retry-After', String(retrySecs));
    return res.status(429).json({
      success: false,
      error: `Too many login attempts. Try again in ${Math.ceil(retrySecs / 60)} minute(s).`
    });
  }

  entry.count += 1;
  return next();
}

// Periodically prune expired rate-limit entries
setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of loginAttempts.entries()) {
    if (now > entry.resetAt) {
      loginAttempts.delete(ip);
    }
  }
}, WINDOW_MS).unref();

// POST /api/auth/login
router.post('/login', loginRateLimiter, async (req, res) => {
  try {
    const { password } = req.body;
    if (!password) {
      return res.status(400).json({ success: false, error: 'Password is required' });
    }

    const isValid = await verifyPassword(password);
    if (!isValid) {
      return res.status(401).json({ success: false, error: 'Invalid master access password' });
    }

    // Reset limiter on successful login
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    loginAttempts.delete(ip);

    const token = generateToken({ user: 'admin', authAt: Date.now() });
    return res.json({
      success: true,
      token,
      message: 'Authentication successful'
    });
  } catch (err) {
    console.error('[Auth] Login error:', err);
    return res.status(500).json({ success: false, error: 'Internal authentication error' });
  }
});

// GET /api/auth/verify
router.get('/verify', requireAuth, (req, res) => {
  return res.json({ success: true, user: req.user });
});

// GET /api/auth/ws-token (short-lived 60s token so long-lived JWT stays out of WS URLs)
router.get('/ws-token', requireAuth, (req, res) => {
  return res.json({ success: true, wsToken: generateWsToken() });
});

// POST /api/auth/change-password
router.post('/change-password', requireAuth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const isValid = await verifyPassword(currentPassword);
    if (!isValid) {
      return res.status(400).json({ success: false, error: 'Current password is incorrect' });
    }

    await updatePassword(newPassword);
    return res.json({ success: true, message: 'Password updated successfully' });
  } catch (err) {
    return res.status(400).json({ success: false, error: err.message });
  }
});

module.exports = router;
