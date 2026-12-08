// Nayku: plain Expo Metro config (ZYX wrapped it with Sentry; Nayku sends no crash reports)
const { getDefaultConfig } = require('expo/metro-config');

module.exports = getDefaultConfig(__dirname);
