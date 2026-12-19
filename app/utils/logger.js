'use strict';

const morgan = require('morgan');

function timestamp() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function sanitizeLog(msg) {
  return String(msg).replace(/[\r\n]+/g, ' ');
}

const logger = {
  info(msg, ...args) {
    console.log(`[info] [${timestamp()}] ${sanitizeLog(msg)}`, ...args);
  },

  error(msg, ...args) {
    console.error(`[error] [${timestamp()}] ${sanitizeLog(msg)}`, ...args);
  },

  auth(msg, ...args) {
    console.log(`[auth] [${timestamp()}] ${sanitizeLog(msg)}`, ...args);
  },

  warn(msg, ...args) {
    console.warn(`[warn] [${timestamp()}] ${sanitizeLog(msg)}`, ...args);
  },

  http(msg) {
    console.log(`[http] [${timestamp()}] ${sanitizeLog(msg).trim()}`);
  },

  morganMiddleware() {
    return morgan(':method :url :status :res[content-length] - :response-time ms', {
      stream: {
        write: (message) => {
          logger.http(message);
        },
      },
      skip: (req) => req.url === '/favicon.ico',
    });
  },
};

module.exports = logger;
