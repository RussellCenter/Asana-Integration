/**
 * Purpose:
 *   Shared application error classes for consistent HTTP and logging behavior.
 *
 * Explanation:
 *   These classes let services throw typed errors with status codes, machine-readable
 *   codes, and safe exposure flags. The Express error handler uses these properties
 *   to decide which message can be returned to the webhook caller and which errors
 *   should remain internal while still being logged for operators.
 */

export class AppError extends Error {
  constructor(message, { statusCode = 500, code = 'APP_ERROR', expose = false, details = undefined } = {}) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.expose = expose;
    this.details = details;
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Unauthorized webhook request') {
    super(message, { statusCode: 401, code: 'UNAUTHORIZED', expose: true });
  }
}

export class BadRequestError extends AppError {
  constructor(message = 'Bad request', details = undefined) {
    super(message, { statusCode: 400, code: 'BAD_REQUEST', expose: true, details });
  }
}
