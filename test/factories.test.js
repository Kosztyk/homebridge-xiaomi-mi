const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const AccessoryFactory = require('../lib/factories/AccessoryFactory.js');
const DeviceFactory = require('../lib/factories/DeviceFactory.js');
const CustomDevice = require('../lib/modules/custom/CustomDevice.js');
const GenericDevice = require('../lib/modules/generic/GenericDevice.js');
const UnknownAccessory = require('../lib/modules/unknown/UnknownAccessory.js');
const UnknownDevice = require('../lib/modules/unknown/UnknownDevice.js');

const logger = { debug() {}, deepDebug() {}, info() {}, warn() {}, error() {} };
const modulesDir = path.resolve(__dirname, '../lib/modules');
const specDir = path.join(__dirname, 'fixtures') + path.sep;

function miotDevice(model, spec = null) {
  return {
    getModel: () => model,
    getMiotSpec: () => spec,
    getType: () => spec?.type,
    getDescription: () => spec?.description,
    async fetchMiotSpec() {},
  };
}

// Compare the selected class with the actual file loaded by the factory.
// This keeps the expected mappings independent from the registry.
function assertLoadedClass(selected, filename) {
  assert.equal(typeof selected, 'function', filename);
  assert.equal(selected, require.cache[filename]?.exports, filename);
}

test('every bundled model takes precedence over a spec match', async () => {
  const models = new Set();
  for (const folder of fs.readdirSync(modulesDir)) {
    const devices = path.join(modulesDir, folder, 'devices');
    if (!fs.existsSync(devices)) continue;
    for (const filename of fs.readdirSync(devices).filter(file => file.endsWith('.js'))) {
      const model = path.basename(filename, '.js');
      assert.ok(!models.has(model), `Duplicate model ${model}`);
      models.add(model);
      const miot = miotDevice(model, { type: 'fan' });
      const device = await DeviceFactory.createDevice(miot, specDir, 'Test', false, logger);
      assertLoadedClass(device.constructor, path.join(devices, filename));
      assert.equal(device.getMiotDevice(), miot);
    }
  }
  assert.ok(models.size > 0);
});

test('every accessory type and its MIoT spec resolve to the matching module', async () => {
  for (const folder of fs.readdirSync(modulesDir, { withFileTypes: true })) {
    if (!folder.isDirectory()) continue;
    const dir = path.join(modulesDir, folder.name);
    const file = fs.readdirSync(dir).find(name => name.endsWith('Accessory.js'));
    assert.ok(file, folder.name);
    const type = path.basename(file, 'Accessory.js');
    assertLoadedClass(AccessoryFactory._getAccessoryClassByType(type, 'Test', logger), path.join(dir, file));

    if (['Unknown', 'Generic', 'Custom'].includes(type)) continue;
    const specType = type === 'ContactSensor' ? 'Magnet Sensor' : type.split(/(?=[A-Z])/).join(' ');
    const miot = miotDevice('new.vendor.model', { type: specType });
    const selected = await DeviceFactory.getDeviceClass(miot, specDir, logger);
    assertLoadedClass(selected, path.join(dir, type + 'Device.js'));
  }
});

test('unrecognized devices use the description, generic spec or unknown fallback', async () => {
  const miot = miotDevice('new.vendor.model', { type: 'other', description: 'air-purifier' });
  const selected = await DeviceFactory.getDeviceClass(miot, specDir, logger);
  assertLoadedClass(selected, path.join(modulesDir, 'airpurifier', 'AirPurifierDevice.js'));
  assert.equal(await DeviceFactory.getDeviceClass(miotDevice('new.vendor.model', {}), specDir, logger), GenericDevice);
  const offline = miotDevice('new.vendor.model');
  offline.fetchMiotSpec = async () => { throw new Error('Offline'); };
  assert.equal(await DeviceFactory.getDeviceClass(offline, specDir, logger), UnknownDevice);
  assert.equal(await DeviceFactory.createDevice(null, specDir, 'Test', false, logger), null);
});

test('custom mode overrides a recognized model', async () => {
  const miot = miotDevice('dmaker.fan.1c', { type: 'fan' });
  const device = await DeviceFactory.createDevice(miot, specDir, 'Test', true, logger);
  assert.ok(device instanceof CustomDevice);
});

test('unknown device creates an unknown accessory, unsupported explicit type returns null', async () => {
  const miot = miotDevice('new.vendor.model');
  miot.findPropertyByType = () => undefined;
  const device = await DeviceFactory.createDevice(miot, specDir, 'Test', false, logger);
  const api = { hap: { Categories: { SWITCH: 8 } }, platformAccessory: class {} };
  const args = ['Test', device, 'uuid', { onlyMainService: true }, api, logger];
  const accessory = AccessoryFactory.createAccessory(...args);
  assert.ok(accessory instanceof UnknownAccessory);
  assert.equal(accessory.getDevice(), device);
  assert.equal(accessory.getUuid(), 'uuid');
  assert.equal(AccessoryFactory.createAccessoryByType('Unsupported', ...args), null);
});

test('path-like and inherited names cannot select classes', async () => {
  for (const id of ['../FanDevice', 'constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    const selected = await DeviceFactory.getDeviceClass(miotDevice(id), specDir, logger);
    assert.equal(selected, UnknownDevice, id);
    assert.ok(!AccessoryFactory._getAccessoryClassByType(id, 'Test', logger), id);
  }
});

test('spec cache reads are limited to valid model identifiers', async t => {
  const read = t.mock.method(fs.promises, 'readFile', async () => '{"type":"fan"}');
  for (const id of ['../other', '..\\other', 'nested/model', '/other']) {
    await DeviceFactory._loadCachedMiotSpecIfAvailable(miotDevice(id), specDir, logger);
  }
  assert.equal(read.mock.callCount(), 0);

  const miot = miotDevice('dmaker.fan.1c');
  let cached;
  miot.setMiotSpec = spec => { cached = spec; };
  await DeviceFactory._loadCachedMiotSpecIfAvailable(miot, specDir, logger);
  assert.equal(read.mock.calls[0].arguments[0], path.join(specDir, 'dmaker.fan.1c.spec.json'));
  assert.deepEqual(cached, { type: 'fan' });
});

test('factory modules use literal imports only', () => {
  const dir = path.resolve(__dirname, '../lib/factories');
  for (const file of fs.readdirSync(dir).filter(name => name.endsWith('.js'))) {
    const source = fs.readFileSync(path.join(dir, file), 'utf8');
    const literals = /\brequire\s*\(\s*(?:'[^'\r\n]*'|"[^"\r\n]*")\s*\)/g;
    assert.ok(!/\brequire\s*\(/.test(source.replace(literals, '')), file);
  }
});

test('the plugin registers the platform named in the Homebridge settings', () => {
  const register = require('../index.js');
  const schema = require('../config.schema.json');
  const pkg = require('../package.json');
  const calls = [];
  register({ hap: {}, registerPlatform: (...args) => calls.push(args) });
  assert.equal(calls.length, 1);
  const [name, alias, Platform, dynamic] = calls[0];
  assert.equal(name, pkg.name);
  assert.equal(alias, schema.pluginAlias);
  assert.equal(alias, 'xiaomi-mi');
  assert.equal(typeof Platform, 'function');
  assert.equal(dynamic, true);
});
