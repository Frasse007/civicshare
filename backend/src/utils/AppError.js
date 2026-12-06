// Stable, machine-readable error codes the frontend and API consumers can switch on.
export const ERROR_CODES = Object.freeze({
  400: 'BAD_REQUEST',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  429: 'RATE_LIMITED',
  500: 'INTERNAL_ERROR',
});

// Operational error with an HTTP status. Thrown by services, rendered by the error handler.
export class AppError extends Error {
  constructor(status, message, details, code) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.details = details;
    this.code = code ?? ERROR_CODES[status] ?? 'ERROR';
  }
  static badRequest(msg, details) { return new AppError(400, msg, details); }
  // A 400 produced by input validation (carries per-field details).
  static validation(details, msg = 'Validation failed') { return new AppError(400, msg, details, 'VALIDATION_FAILED'); }
  static unauthorized(msg = 'Authentication required') { return new AppError(401, msg); }
  static forbidden(msg = 'You do not have permission to do that') { return new AppError(403, msg); }
  static notFound(msg = 'Resource not found') { return new AppError(404, msg); }
  static conflict(msg, details) { return new AppError(409, msg, details); }
}