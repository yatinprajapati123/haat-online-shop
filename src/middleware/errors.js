const { HttpError } = require('../lib/errors');

function notFound(req, res, next) {
  next(new HttpError(404, 'Not found'));
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let status = 500;
  let message = 'Something went wrong. Please try again.';
  let details;
  let code = err.code === 'CSRF' ? 'CSRF' : undefined;

  if (err instanceof HttpError) {
    status = err.status; message = err.message; details = err.details;
  } else if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') {
    status = err.type === 'entity.too.large' ? 413 : 400; message = 'Invalid request body';
  } else if (err.code === '23505') {
    status = 409; message = 'That already exists';
  } else if (err.code === '23503') {
    status = 409; message = 'This record is in use by other records and cannot be changed that way';
  } else if (err.code === '23514') {
    status = 400; message = 'A value was outside the allowed range';
  } else {
    console.error(`[error] ${req.method} ${req.originalUrl}:`, err);
  }
  if (res.headersSent) return;
  res.status(status).json({ error: message, ...(details && { details }), ...(code && { code }) });
}

module.exports = { notFound, errorHandler };
