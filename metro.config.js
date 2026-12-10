const { getDefaultConfig } = require('expo/metro-config');
const { devResetMiddleware } = require('./scripts/dev-reset-middleware.cjs');

const config = getDefaultConfig(__dirname);

config.server.enhanceMiddleware = (metroMiddleware) => (request, response, next) =>
  devResetMiddleware(request, response, () => metroMiddleware(request, response, next));

module.exports = config;
