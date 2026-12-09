function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  if (error.name === 'ValidationError') {
    const details = Object.values(error.errors)
      .map((item) => item.message)
      .join('; ');
    return res.status(400).json({
      success: false,
      message: 'Validation failed',
      error: { code: 'VALIDATION_ERROR', details }
    });
  }

  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      message: 'Invalid JSON body',
      error: { code: 'INVALID_JSON', details: 'Request body must contain valid JSON' }
    });
  }

  if (error.type === 'entity.too.large') {
    return res.status(413).json({
      success: false,
      message: 'Request body is too large',
      error: { code: 'REQUEST_TOO_LARGE', details: 'Request body exceeds the allowed size' }
    });
  }

  if (Number.isInteger(error.status) && error.status >= 400 && error.status < 500) {
    return res.status(error.status).json({
      success: false,
      message: error.message,
      error: { code: error.code || 'REQUEST_ERROR' }
    });
  }

  console.error(JSON.stringify({
    error: error.name || 'Error',
    cleanupFailed: Boolean(error.cleanupError),
    path: req.path,
    method: req.method
  }));
  return res.status(500).json({
    success: false,
    message: 'Internal server error',
    error: { code: 'INTERNAL_SERVER_ERROR', details: 'An unexpected error occurred' }
  });
}

module.exports = errorHandler;

