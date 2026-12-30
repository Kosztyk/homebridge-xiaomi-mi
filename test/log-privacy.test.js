const assert = require('node:assert/strict');
const test = require('node:test');
const { inspect } = require('node:util');
const { Response } = require('node-fetch');
const Logger = require('../lib/utils/Logger.js');
const Errors = require('../lib/utils/Errors.js');
const MiotDevice = require('../lib/protocol/MiotDevice.js');
const MiioProtocol = require('../lib/protocol/MiioProtocol.js');
const MiotAction = require('../lib/protocol/MiotAction.js');
const { safeErrorSummary } = require('../lib/protocol/LogDiagnostics.js');

// Synthetic markers in every field so leaking even an unlabelled value fails.
const credentials = {
  userId: 'private-id', ssecurity: 'private-secret', serviceToken: 'private-token',
};
const username = 'private-name@example.invalid';
const password = 'private-password';
const location = 'https://example.invalid/redirect?ticket=private-redirect';
const verifyUrl = 'https://example.invalid/fe/service/identity/authStart?s=private-session';

function capture(t) {
  const traces = [];
  const record = (...args) => traces.push(inspect(args, { depth: null }));
  const logger = new Logger({ info: record, debug: record, warn: record, error: record });
  logger.setDeepDebugLogEnabled(true);
  t.after(() => {
    assert.ok(traces.length);
    assert.doesNotMatch(traces.join('\n'), /private-|example\.invalid|_nonce|signature|set-cookie/i);
  });
  return logger;
}

// Load only this test's MiCloud instance with an offline transport, restoring
// the normal module cache before exercising any asynchronous code.
function cloudFixture(t, replies) {
  const logger = capture(t);
  const fetchPath = require.resolve('node-fetch');
  const cloudPath = require.resolve('../lib/protocol/MiCloud.js');
  const savedFetch = require.cache[fetchPath].exports;
  const savedCloud = require.cache[cloudPath];
  try {
    require.cache[fetchPath].exports = async (url, opts) => {
      const reply = replies.shift();
      if (typeof reply === 'function') return reply(url, opts);
      if (reply instanceof Response) return reply;
      return new Response(JSON.stringify(reply));
    };
    delete require.cache[cloudPath];
    const MiCloud = require('../lib/protocol/MiCloud.js');
    return new MiCloud(logger);
  } finally {
    require.cache[fetchPath].exports = savedFetch;
    require.cache[cloudPath] = savedCloud;
  }
}

test('login and device lookup keep all credentials available to the caller but out of debug logs', async t => {
  const account = { ...credentials, location };
  const device = { did: 'private-device', model: 'example.sensor', token: 'private-local', extra: { owner: username } };
  const cloud = cloudFixture(t, [
    { _sign: 'private-sign' }, account,
    new Response('private-response', { headers: { 'set-cookie': 'serviceToken=private-token; Path=/' } }),
    { result: { list: [device] } },
    { message: 'private-cloud-error' },
    new Response('private-raw-body', { status: 401, statusText: 'private-denied' }),
  ]);
  await cloud.login(username, password);
  assert.equal(cloud.getServiceToken().serviceToken, credentials.serviceToken);
  await assert.rejects(cloud.login(username, password), e => !e.message.includes(username));
  cloud.setUseUnencryptedRequests(true);
  const miot = Object.assign(Object.create(MiotDevice.prototype), {
    logger: cloud.logger, miCloud: cloud, deviceId: 'private-device',
  });
  await miot._fetchCloudDeviceInfoDevice();
  assert.deepEqual(miot.getCloudDeviceInfo(), device);
  await cloud.request('/home/device_list', { id: 'private-request' });
  cloud.setUseUnencryptedRequests(false);
  await assert.rejects(cloud.request('/home/device_list', { id: 'private-encrypted-request' }), /HTTP 401/);
  cloud.logout();
});

test('2FA redirects, identity data, cookies and malformed headers stay out of deep debug', async t => {
  const cloud = cloudFixture(t, [
    new Response('{"flag":8,"email":"private-email"}', { headers: { 'set-cookie': 'identity_session=private-session' } }),
    { code: 0, location },
    new Response('', { status: 302, headers: {
      location: '/private-next', 'extension-pragma': 'private-bad-json',
      'set-cookie': 'userId=private-id',
    } }),
    new Response('', { headers: {
      'extension-pragma': '{"ssecurity":"private-secret"}',
      'set-cookie': 'serviceToken=private-token',
    } }),
  ]);
  await cloud.loginTwoFa(verifyUrl, 'private-ticket');
  for (const [field, value] of Object.entries(credentials)) assert.equal(cloud.getServiceToken()[field], value);
  cloud._storeSetCookies({ headers: { raw() { throw new Error('private-cookie'); } } });
});

test('cloud failures suppress signed locations, status text, snippets and server-provided error messages', async t => {
  const cloud = cloudFixture(t, [
    { notificationUrl: verifyUrl },
    new Response('private-content', { status: 403, statusText: 'private-status' }),
    new Response('private-invalid-json'),
    () => { throw Object.assign(new Error(location), { code: 'ETIMEDOUT' }); },
    new Response('{"flag":4}', { headers: { 'set-cookie': 'identity_session=private-session' } }),
    { code: 1, desc: 'private-details', tips: 'private-tips' },
  ]);
  await assert.rejects(cloud._loginStep2(username, password, 'private-sign'), err => {
    assert.ok(err instanceof Errors.TwoFactorRequired);
    assert.equal(err.notificationUrl, verifyUrl);
    assert.doesNotMatch(safeErrorSummary(err), /private-/);
    return true;
  });
  const cleanFailure = pattern => err => {
    assert.match(err.message, pattern);
    assert.doesNotMatch(err.message, /private-|example\.invalid/);
    return true;
  };
  await assert.rejects(cloud._loginStep3(location), cleanFailure(/403/));
  await assert.rejects(cloud._loginStep1(), cleanFailure(/Invalid JSON/));
  await assert.rejects(cloud._loginStep3(location), cleanFailure(/ETIMEDOUT/));
  await assert.rejects(cloud.loginTwoFa(verifyUrl, 'private-ticket'), cleanFailure(/2FA/));
});

test('connection and command diagnostics never echo device replies, arguments or exception stacks', async t => {
  const logger = capture(t);
  const miot = Object.assign(Object.create(MiotDevice.prototype), {
    logger, deviceId: 'private-device', localConnected: true, shouldUseMiCloud: () => false,
    miioProtocol: { getDevice: () => ({ deviceInfo: { fw_ver: '1.0', token: 'private-local' } }) },
    _runTimeoutAction() {}, _disconnect() {},
    miotAction: async () => ({ code: -4002, message: 'private-reply' }),
  });
  await miot._localDeviceSetup();
  const action = new MiotAction('start', 2, 1, '', '', [1]);
  await assert.rejects(miot.executeAction(action, ['private-input']), err =>
    err.message.includes('-4002') && !err.message.includes('private-'));
  const failure = Object.assign(new Error(location), { code: 'private-code' });
  await miot._handleConnectionError(failure, 'connection', () => {});
  await miot._handleConnectionError(new Errors.TwoFactorRequired(verifyUrl), 'connection', () => {});
  miot.miotAction = async () => { throw failure; };
  await assert.rejects(miot.executeAction(action), err => err === failure);
});

test('LAN packet logging omits credentials on successful replies, device errors and broken JSON', async t => {
  const logger = capture(t);
  const protocol = Object.assign(Object.create(MiioProtocol.prototype), {
    logger, _devices: new Map(), handshake: async () => {}, _decryptMessage: (_, message) => message,
  });
  const reply = payload => async (ip, req) => protocol._onMessage(ip, Buffer.from(JSON.stringify({ id: req.id, ...payload })));
  protocol._send = reply({ result: { token: 'private-token' } });
  assert.equal((await protocol.send('device', 'miIO.info', [], { timeout: 5 })).token, 'private-token');
  protocol._send = reply({ error: { code: -4004, message: 'private-device-error' } });
  await assert.rejects(protocol.send('device', 'action', ['private-input'], { timeout: 5 }), err =>
    err.code === -4004 && !err.message.includes('private-'));
  protocol._send = reply({ error: { code: -4004, message: 'user ack timeout: private-details' } });
  await assert.rejects(protocol.send('device', 'action', [], { timeout: 5 }), { message: 'user ack timeout' });
  protocol._send = reply({});
  await assert.rejects(protocol.send('device', 'action', [], { timeout: 5 }), /Device rejected command/);
  protocol._onMessage('device', Buffer.from('private-invalid-json'));
});

test('UI errors never echo malformed credentials, while the two-factor link reaches its dedicated field', async t => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const os = require('node:os');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'xiaomi-session-'));
  t.after(() => fs.rm(root, { force: true, recursive: true }));
  const file = path.join(root, require('../lib/constants/Constants').MICLOUD_SESSION_CACHE_LOCATION);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, 'private-malformed-cookie');
  const requests = {};
  const uiPath = require.resolve('@homebridge/plugin-ui-utils');
  const cloudPath = require.resolve('../lib/protocol/MiCloud');
  const serverPath = require.resolve('../homebridge-ui/server');
  const original = [uiPath, cloudPath, serverPath].map(key => [key, require.cache[key]]);
  class FakeServer {
    homebridgeStoragePath = root;
    onRequest(route, handler) { requests[route] = handler; }
    ready() {}
  }
  class FakeCloud {
    setRequestTimeout() {}
    async login(user) {
      if (user === username) throw new Errors.TwoFactorRequired(verifyUrl);
      throw new Error('private-login-response');
    }
    async loginTwoFa() { throw new Error('private-2fa-ticket'); }
  }
  try {
    require.cache[uiPath] = { loaded: true, exports: { HomebridgePluginUiServer: FakeServer } };
    require.cache[cloudPath] = { loaded: true, exports: FakeCloud };
    require(serverPath);
  } finally {
    for (const [key, entry] of original) {
      if (entry) require.cache[key] = entry;
      else delete require.cache[key];
    }
  }
  const session = await requests['/get-cached-micloud-session']({});
  assert.equal(session.success, false);
  assert.match(session.error, /invalid/i);
  assert.doesNotMatch(session.error, /private-/);
  const challenge = new Errors.TwoFactorRequired(verifyUrl);
  assert.doesNotMatch([challenge.stack, JSON.stringify(challenge), inspect(challenge)].join(' '), /private-|example\.invalid/);
  for (const route of ['/login-to-micloud', '/get-all-devices']) {
    const reply = await requests[route]({ username, password });
    assert.equal(reply.url, verifyUrl);
    assert.doesNotMatch(reply.error, /private-/);
    for (const input of [{ username: 'other', password }, { verifyUrl, twoFaTicket: 'private-ticket' }]) {
      const failed = await requests[route](input);
      assert.equal(failed.success, false);
      assert.doesNotMatch(JSON.stringify(failed), /private-|example\.invalid/);
    }
  }
});

test('CLI token updates and sign-in failures do not echo user input', async t => {
  const { spawnSync } = require('node:child_process');
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const dir = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'xiaomi-cli-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const cli = require.resolve('../cli/index.js');
  const file = path.join(dir, 'credentials.json');
  await fs.writeFile(file, 'private-broken-credentials');
  const run = args => spawnSync(process.execPath, [cli, ...args], {
    cwd: dir, encoding: 'utf8', timeout: 10000,
    env: { ...process.env, HOME: dir, USERPROFILE: dir, XDG_CONFIG_HOME: dir, APPDATA: dir, LOCALAPPDATA: dir },
  });
  const update = run(['tokens', 'update', '192.0.2.1', 'private-cli-token']);
  assert.equal(update.status, 0);
  assert.match(update.stdout, /Updated token/);
  const login = run(['cloud', 'login', '--file', file]);
  assert.equal(login.status, 1);
  assert.match(login.stdout, /credentials file/);
  for (const result of [update, login]) assert.doesNotMatch(result.stdout + result.stderr, /private-/);
});
