const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const env = require('../config/env');
const { sanitizeInPlace } = require('../utilities/helpers');

const requestId = (req, res, next) => {
  req.id = req.get('x-request-id') || crypto.randomUUID();
  res.setHeader('x-request-id', req.id);
  next();
};

const sanitize = (req, _res, next) => {
  sanitizeInPlace(req.body);
  sanitizeInPlace(req.query);
  sanitizeInPlace(req.params);
  next();
};

const limiter = (windowMs, max) =>
  env.rateLimitEnabled
    ? rateLimit({
        windowMs,
        max,
        standardHeaders: true,
        legacyHeaders: false,
        handler: (_req, res) =>
          res.status(429).json({ success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests, please try again later' } }),
      })
    : (_req, _res, next) => next();

const apiLimiter = limiter(15 * 60 * 1000, 600);
const authLimiter = limiter(15 * 60 * 1000, 20);
const publicLimiter = limiter(15 * 60 * 1000, 60);

module.exports = { requestId, sanitize, apiLimiter, authLimiter, publicLimiter };

