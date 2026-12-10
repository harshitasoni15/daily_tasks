const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const {
  TOKEN_ISSUER,
  TOKEN_AUDIENCE,
  getJwtSecret
} = require('../services/authService');

function requirePatient(req, res, next) {
  const authorization = req.get('authorization') || '';
  const match = /^Bearer ([^\s]+)$/.exec(authorization);
  if (!match) {
    return res.status(401).json({
      error: { code: 'UNAUTHENTICATED', message: 'A valid bearer token is required' }
    });
  }

  const secret = getJwtSecret();
  let claims;
  try {
    claims = jwt.verify(match[1], secret, {
      algorithms: ['HS256'],
      issuer: TOKEN_ISSUER,
      audience: TOKEN_AUDIENCE
    });
  } catch {
    return res.status(401).json({
      error: { code: 'UNAUTHENTICATED', message: 'A valid bearer token is required' }
    });
  }

  if (!claims.sub || !mongoose.isObjectIdOrHexString(claims.sub)) {
    return res.status(401).json({
      error: { code: 'UNAUTHENTICATED', message: 'A valid bearer token is required' }
    });
  }

  req.patient = { id: claims.sub };
  return next();
}

module.exports = requirePatient;
