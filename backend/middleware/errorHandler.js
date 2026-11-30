const mongoose = require('mongoose');
const env = require('../config/env');
const logger = require('../utilities/logger');
const AppError = require('../utilities/AppError');

const notFound = (req, _res, next) => next(AppError.notFound(`Route not found: ${req.method} ${req.originalUrl}`));

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, _next) => {
  let e = err;

  if (e instanceof mongoose.Error.ValidationError) {
    e = AppError.badRequest('Validation failed', Object.values(e.errors).map((x) => ({ field: x.path, message: x.message })));
  } else if (e instanceof mongoose.Error.CastError) {
    e = AppError.badRequest(`Invalid value for ${e.path}`);
  } else if (e?.code === 11000) {
    e = AppError.conflict('Duplicate value', 'DUPLICATE', Object.keys(e.keyPattern || {}).map((f) => ({ field: f, message: 'already exists' })));
  } else if (e?.type === 'entity.parse.failed') {
    e = AppError.badRequest('Malformed JSON body');
  } else if (e?.type === 'entity.too.large') {
    e = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body too large');
  } else if (!(e instanceof AppError)) {
    logger.error({ err: e, requestId: req.id }, 'Unhandled error');
    e = new AppError(500, 'INTERNAL_ERROR', env.isProd ? 'Something went wrong' : e.message);
  }

  res.status(e.status).json({
    success: false,
    error: { code: e.code, message: e.message, details: e.details, requestId: req.id },
  });
};

module.exports = { notFound, errorHandler };
