class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.isOperational = true;
  }

  static badRequest(message, details) { return new AppError(400, 'VALIDATION_ERROR', message, details); }
  static unauthenticated(message = 'Authentication required') { return new AppError(401, 'UNAUTHENTICATED', message); }
  static forbidden(message = 'You do not have permission to perform this action') { return new AppError(403, 'FORBIDDEN', message); }
  static notFound(message = 'Resource not found') { return new AppError(404, 'NOT_FOUND', message); }
  static conflict(message, code = 'CONFLICT', details) { return new AppError(409, code, message, details); }
  static businessRule(message, details) { return new AppError(422, 'BUSINESS_RULE_VIOLATION', message, details); }
}

module.exports = AppError;
