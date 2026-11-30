const crypto = require('crypto');
const mongoose = require('mongoose');

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Parses ?page&limit&sort into Mongoose-friendly values. sort: "-createdAt,name". */
function parsePagination(query, { defaultSort = '-createdAt', allowedSort = [] } = {}) {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 100);
  const sort = {};
  String(query.sort || defaultSort)
    .split(',')
    .filter(Boolean)
    .forEach((f) => {
      const desc = f.startsWith('-');
      const key = f.replace(/^[-+]/, '');
      if (!allowedSort.length || allowedSort.includes(key)) sort[key] = desc ? -1 : 1;
    });
  if (!Object.keys(sort).length) sort.createdAt = -1;
  return { page, limit, skip: (page - 1) * limit, sort };
}

const pageMeta = (page, limit, total) => ({ page, limit, total, totalPages: Math.ceil(total / limit) || 1 });

/**
 * Runs fn(session) in a MongoDB transaction (replica set required), retrying transient errors.
 */
async function withTransaction(fn) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

/** Removes keys starting with "$" or containing "." (NoSQL operator injection) in-place. */
function sanitizeInPlace(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  for (const key of Object.keys(obj)) {
    if (key.startsWith('$') || key.includes('.')) delete obj[key];
    else sanitizeInPlace(obj[key]);
  }
  return obj;
}

module.exports = { asyncHandler, sha256, escapeRegex, parsePagination, pageMeta, withTransaction, sanitizeInPlace };
