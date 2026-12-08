const { background } = require('./constants/grace-and-bloom.json');

module.exports = ({ config }) => ({
  ...config,
  plugins: config.plugins.map((plugin) => {
    if (!Array.isArray(plugin) || plugin[0] !== 'expo-splash-screen') return plugin;
    return [plugin[0], { ...plugin[1], backgroundColor: background }];
  }),
});
