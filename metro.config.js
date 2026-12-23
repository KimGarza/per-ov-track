const { getDefaultConfig } = require('expo/metro-config');
const { devResetMiddleware } = require('./scripts/dev-reset-middleware.cjs');

const { devPreviewMiddleware } = require("./scripts/dev-preview-middleware.cjs");

const config = getDefaultConfig(__dirname);

config.server.enhanceMiddleware = (metroMiddleware) => (request, response, next) =>
  devResetMiddleware(request, response, () =>
    devPreviewMiddleware(request, response, () => metroMiddleware(request, response, next)));

module.exports = config;
