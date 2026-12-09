const jwt = require('jsonwebtoken');

function authenticateUploadUser(req, res, next) {
  const authorization = req.get('authorization');
  const match = authorization && authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required',
      error: { code: 'AUTHENTICATION_REQUIRED' }
    });
  }

  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    return next(new Error('JWT_SECRET must be configured with at least 32 characters'));
  }

  try {
    const payload = jwt.verify(match[1], secret, { algorithms: ['HS256'] });
    const ownerId = payload.sub || payload.userId;
    if (typeof ownerId !== 'string' || !ownerId.trim() || ownerId.length > 100) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired token',
        error: { code: 'INVALID_TOKEN' }
      });
    }
    req.user = { id: ownerId.trim() };
    return next();
  } catch {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired token',
      error: { code: 'INVALID_TOKEN' }
    });
  }
}

module.exports = authenticateUploadUser;
