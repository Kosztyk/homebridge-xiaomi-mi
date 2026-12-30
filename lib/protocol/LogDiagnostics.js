const Errors = require('../utils/Errors.js');

// Transport errors can include the full request URL, cookies, or response text.
// Log only known failure types and protocol codes, never the raw error or stack.
const knownCodes = new Set([
  'timeout', 'ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'EHOSTUNREACH',
  'ENETUNREACH', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE', 'EADDRINUSE',
  'EACCES', 'ENOENT', 'EPERM', 'EROFS', 'ENOSPC', 'ERR_INVALID_URL',
]);

function safeErrorSummary(err) {
  if (err instanceof Errors.TwoFactorRequired) return 'two-factor authentication required, sign in through the plugin settings';
  if (err instanceof Errors.MissingMiCloudCredentials) return 'missing MiCloud credentials';
  if (err instanceof Errors.MissingDeviceId) return 'missing device ID';
  if (err instanceof Errors.DeviceNotFound) return 'device missing from this MiCloud region';
  if (err instanceof Errors.DeviceNotOnline) return 'device offline';
  if (err instanceof Errors.UnknownDeviceModel) return 'unknown device model';
  if (err instanceof SyntaxError) return 'invalid data format';
  if (knownCodes.has(err?.code)) return err.code;
  if (Number.isSafeInteger(err?.code) && err.code < 0) return 'device error ' + err.code;
  if (Number.isInteger(err?.status) && err.status >= 100 && err.status < 600) return 'HTTP ' + err.status;
  if (err?.type === 'request-timeout' || err?.type === 'body-timeout') return 'timeout';
  return 'request failed';
}

module.exports = { safeErrorSummary };
