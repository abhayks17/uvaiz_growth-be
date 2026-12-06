import express from 'express';
import { login, getMe, logout } from '../controllers/authController.js';
import { authenticate } from '../middleware/roleAuth.js';

const router = express.Router();

// Lightweight in-memory rate limiter for /api/auth/login (max 15 attempts per 15 min per IP)
const loginAttempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 15;

const loginRateLimiter = (req, res, next) => {
  const ip = (req.headers['x-forwarded-for'] || req.ip || 'unknown').toString().split(',')[0].trim();
  const now = Date.now();
  const entry = loginAttempts.get(ip);

  if (!entry || now > entry.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    // Occasional cleanup to prevent unbounded memory growth
    if (loginAttempts.size > 2000) {
      for (const [k, v] of loginAttempts.entries()) {
        if (now > v.resetAt) loginAttempts.delete(k);
      }
    }
    return next();
  }

  entry.count += 1;
  if (entry.count > MAX_ATTEMPTS) {
    const retryAfterSec = Math.ceil((entry.resetAt - now) / 1000);
    return res.status(429).json({
      success: false,
      message: `Too many login attempts. Please try again in ${Math.ceil(retryAfterSec / 60)} minute(s).`,
    });
  }

  return next();
};

router.post('/login', loginRateLimiter, login);
router.get('/me', authenticate, getMe);
router.post('/logout', authenticate, logout);

export default router;
