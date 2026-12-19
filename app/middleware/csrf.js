'use strict';

const crypto = require('crypto');
const logger = require('../utils/logger');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function tokensEqual(expected, provided) {
  if (typeof expected !== 'string' || typeof provided !== 'string') {
    return false;
  }
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

/**
 * Synchronizer Token CSRF middleware basato su crypto nativo di Node.js
 */
function csrfProtection(req, res, next) {
  if (!req.session) {
    return next(new Error('Sessione non inizializzata per la protezione CSRF'));
  }

  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('hex');
  }

  res.locals.csrfToken = req.session.csrfToken;

  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const providedToken = (req.body && req.body._csrf) || req.get('x-csrf-token') || '';
  if (!tokensEqual(req.session.csrfToken, providedToken)) {
    logger.warn(`Richiesta CSRF respinta su [${req.method} ${req.originalUrl}]`);
    return res.status(403).send('Token CSRF mancante o non valido');
  }

  return next();
}

module.exports = {
  csrfProtection,
};
