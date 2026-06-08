/**
 * Middleware: handles requests to undefined routes.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} next
 */
const notFound = (req, res, next) => {
  const err = new Error(`Route Not Found: ${req.originalUrl}`);
  err.status = 404;
  next(err);
};

/**
 * Global Express error handler.
 * Sends a structured JSON error response.
 * @param {Error & { status?: number }} err
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 * @param {import('express').NextFunction} _next
 */
const errorHandler = (err, req, res, _next) => {
  const status = err.status || 500;
  const message =
    status === 500 ? 'Internal server error' : err.message;

  if (status === 500) {
    console.error('[errorHandler]', err);
  }

  res.status(status).json({ error: message });
};

module.exports = { notFound, errorHandler };
