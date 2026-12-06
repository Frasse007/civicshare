import { AppError, ERROR_CODES } from '../utils/AppError.js';

export function notFoundHandler(req, _res, next) {
  next(AppError.notFound(`Route ${req.method} ${req.originalUrl} not found`));
}

const body = (req, status, message, details, code = ERROR_CODES[status]) => ({
  error: { code, message, ...(details ? { details } : {}), requestId: req.id },
});

/**
 * Single place where errors become JSON. Every failure has the same shape:
 *   { error: { code, message, details?, requestId } }
 * Stack traces and internal messages are never sent to the client; 500s are logged with the request id.
 */
export function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.status).json(body(req, err.status, err.message, err.details, err.code));
  }
  // body-parser errors (malformed JSON, payload too large)
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json(body(req, 400, 'Malformed JSON body'));
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json(body(req, 413, 'Request body too large'));
  }
  console.error(`[${req.id}] ${req.method} ${req.originalUrl}`, err);
  return res.status(500).json(body(req, 500, 'Internal server error'));
}
