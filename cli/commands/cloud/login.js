const log = require('../../log');
const { safeErrorSummary } = require('../../../lib/protocol/LogDiagnostics');
const { TwoFactorRequired } = require('../../../lib/utils/Errors');
const fs = require('fs').promises;
const MiCloudHelper = require('../../../lib/tools/MiCloudHelper');

exports.command = 'login';
exports.description = 'Log in to the MiCloud';
exports.builder = {
  username: {
    alias: 'u',
    type: 'string',
    description: 'Username'
  },
  password: {
    alias: 'p',
    type: 'string',
    description: 'Password'
  },
  file: {
    alias: 'f',
    type: 'string',
    description: 'File with the micloud credentials'
  }
};

exports.handler = async argv => {
  let {
    username,
    password,
    file
  } = argv;

  if (!file && (!username || !password)) {
    file = './micloudlogin.json';
  }

  if (file) {
    if (file.endsWith('/')) {
      file = file + 'micloudlogin.json';
    }
    try {
      const credentials = JSON.parse(await fs.readFile(file, 'utf8'));
      username = credentials.username;
      password = credentials.password;
    } catch {
      log.error('Could not read the MiCloud credentials file. Check its path and JSON format.');
      process.exitCode = 1;
      return;
    }
  }

  if (!username || !password) {
    log.error('Provide a username and password or a MiCloud credentials file.');
    process.exitCode = 1;
    return;
  }

  try {
    await MiCloudHelper.login(username, password);
    log.success('Successfully logged in to MiCloud.');
  } catch (err) {
    log.error('MiCloud login failed: ' + safeErrorSummary(err));
    // Keep the interactive sign-in step out of redirected output and logs.
    if (err instanceof TwoFactorRequired && process.stdout.isTTY && err.notificationUrl) {
      process.stdout.write('Private verification link (do not share): ' + err.notificationUrl + '\n');
    }
    process.exitCode = 1;
  }
};
