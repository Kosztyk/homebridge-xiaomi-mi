'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const MiCloud = require('../lib/protocol/MiCloud');
const MiotDevice = require('../lib/protocol/MiotDevice');
const MiotProperty = require('../lib/protocol/MiotProperty');
const BathHeaterDevice = require('../lib/modules/bathheater/BathHeaterDevice');
const ModuleRegistry = require('../lib/factories/ModuleRegistry');
const AccessoryFactory = require('../lib/factories/AccessoryFactory');
const Errors = require('../lib/utils/Errors');
const Events = require('../lib/constants/Events');

const logger = { info() {}, debug() {}, deepDebug() {}, warn() {}, error: assert.fail };
const session = { serviceToken: 'test', userId: 'test', ssecurity: 'test' };
const model = 'yeelink.bhf_light.v2';
const match = { did: '123', model, isOnline: true };

class HapStatusError extends Error {
  constructor(code) { super(); this.hapStatus = code; }
}
const noResponse = error => error instanceof HapStatusError && error.hapStatus === -70402;
const C = {
  Active: { INACTIVE: 0, ACTIVE: 1 },
  CurrentHeaterCoolerState: { INACTIVE: 0, IDLE: 1, HEATING: 2 },
  TargetHeaterCoolerState: { HEAT: 1 }, TargetHeatingCoolingState: { HEAT: 1 },
  TemperatureDisplayUnits: { CELSIUS: 0 }, CurrentTemperature: {}, HeatingThresholdTemperature: {},
};
class Field {
  updates = [];
  onGet(fn) { this.read = fn; return this; }
  onSet(fn) { this.write = fn; return this; }
  setValue() { return this; }
  setProps() { return this; }
  updateValue(value) { this.updates.push(value); }
}
class HeaterCooler {
  fields = new Map();
  getCharacteristic(type) {
    if (!this.fields.has(type)) this.fields.set(type, new Field());
    return this.fields.get(type);
  }
}
const api = {
  hap: { Service: { HeaterCooler }, Characteristic: C, HapStatusError, HAPStatus: { SERVICE_COMMUNICATION_FAILURE: -70402 }, Categories: {} },
  platformAccessory: class { addService() {} },
};

// Exercise the real protocol, model, event handlers and HomeKit callbacks.
// Stub only the cloud transport. No lookup or command can reach a device.
async function fixture(t, name = model) {
  const miot = new MiotDevice('192.0.2.1', '00'.repeat(16), '123', name, 'Test', logger);
  t.after(() => miot.miioProtocol.destroy());
  const Model = ModuleRegistry.loadModel(name);
  const device = new Model(miot, 'Test', logger);
  await device.initDevice();
  device.accessoryWrapper = AccessoryFactory.createAccessory('Test', device, 'uuid', { onlyMainService: true }, api, logger);
  const service = device.accessoryWrapper.heaterService;
  const power = service.getCharacteristic(C.Active);
  const current = service.getCharacteristic(C.CurrentHeaterCoolerState);
  const cloud = miot.miCloud = new MiCloud(logger);
  miot.setMiCloudConfig({ global: { useCachedSession: true }, cachedSession: session });
  cloud.request = async (path, data) => {
    assert.equal(path, '/home/device_list');
    assert.deepEqual(data.dids, ['123']);
    return { result: { list: [match] } };
  };
  function unavailable() {
    for (const field of [power, current]) {
      assert.throws(field.read, noResponse);
      assert.ok(noResponse(field.updates.at(-1)));
    }
  }
  return { miot, device, cloud, power, current, unavailable };
}

test('cached login and a missing cloud device never report an idle bath heater', async t => {
  const { miot, device, cloud, power, unavailable } = await fixture(t);
  let resolve;
  cloud.request = () => new Promise(done => { resolve = done; });
  const pending = miot._connectToCloudDevice();
  assert.equal(cloud.isLoggedIn(), true);
  assert.equal(miot.isConnectedToCloud(), false);
  device.updateAccessoryStatus();
  unavailable();
  resolve({ result: { list: [] } });
  await assert.rejects(pending, Errors.DeviceNotFound);
  assert.equal(miot.isConnected(), false);
  device.updateAccessoryStatus();
  unavailable();
  await assert.rejects(power.write(0), noResponse);
  assert.ok(power.updates.every(noResponse));
});

test('each lookup needs a matching device ID and cannot reuse stale cloud metadata', async t => {
  const { miot, cloud } = await fixture(t);
  for (const record of [null, {}, { model }, { did: '456', model }]) {
    cloud.setServiceToken(session);
    cloud.getDevice = async () => ({ did: 123 });
    await miot._fetchCloudDeviceInfoDevice();
    assert.equal(miot.isConnectedToCloud(), true);
    assert.equal(miot.getModel(), model);
    cloud.getDevice = async () => record;
    await assert.rejects(miot._fetchCloudDeviceInfoDevice(), Errors.DeviceNotFound);
    assert.equal(miot.isConnectedToCloud(), false);
  }
});

test('failed lookup after password login permits retry, and disconnect invalidates the match', async t => {
  const { miot, cloud } = await fixture(t);
  miot.setMiCloudConfig({ global: { username: 'test', password: 'test' } });
  cloud.login = async () => {
    assert.equal(cloud.isLoggedIn(), false, 'MiCloud refuses a second login');
    cloud.setServiceToken(session);
  };
  cloud.getDevice = async () => { throw new Error('timeout'); };
  await assert.rejects(miot._connectToCloudDevice(), /timeout/);
  assert.equal(miot.isConnectedToCloud(), false);
  cloud.getDevice = async () => match;
  await miot._connectToCloudDevice();
  assert.equal(miot.isConnected(), true);
  miot._disconnect();
  cloud.setServiceToken(session);
  assert.equal(miot.isConnectedToCloud(), false);
});

test('a cloud bath heater waits for a new mode on connection and reconnection', async t => {
  const { miot, cloud, power, current, unavailable } = await fixture(t);
  await miot._connectToCloudDevice();
  unavailable();
  let mode = 2;
  cloud.miotGetProps = async params => params.map(p => p.siid === 3 && p.piid === 1 ? { code: 0, value: mode } : { code: -4001 });
  await miot.pollProperties();
  assert.equal(power.read(), C.Active.ACTIVE);
  assert.equal(current.updates.at(-1), C.CurrentHeaterCoolerState.HEATING);
  miot._disconnect();
  unavailable();
  await miot._connectToCloudDevice();
  unavailable();
  for (mode of [undefined, null, 99]) {
    await miot.pollProperties();
    unavailable();
  }
  mode = 1;
  await miot.pollProperties();
  assert.equal(power.read(), C.Active.INACTIVE);
  assert.equal(current.updates.at(-1), C.CurrentHeaterCoolerState.IDLE);
});

test('a matching offline device can poll through its session and recover', async t => {
  const { miot, cloud, power, unavailable } = await fixture(t);
  cloud.getDevice = async () => ({ ...match, isOnline: false });
  await miot._connectToCloudDevice();
  assert.equal(miot.isConnectedToCloud(), true);
  unavailable();
  cloud.miotGetProps = async params => params.map(() => ({ code: 0, value: 2 }));
  await miot.pollProperties();
  assert.equal(power.read(), C.Active.ACTIVE);
});

test('local water heater still works without a cloud session and waits for confirmed power', async t => {
  const { miot, device, power, unavailable } = await fixture(t, 'viomi.waterheater.e8');
  miot.getDeviceInfo = () => ({ model: 'viomi.waterheater.e8' });
  miot.localConnected = true;
  miot.emit(Events.MIOT_DEVICE_CONNECTED, miot);
  assert.equal(miot.isConnected(), true);
  unavailable();
  for (const value of [false, true, 0, 1]) {
    device.heatingProp().updateInternalValue(value);
    miot.emit(Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED, miot);
    assert.equal(power.read(), Number(value));
  }
  device.heatingProp().updateInternalValue(null);
  miot.emit(Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED, miot);
  unavailable();
});

test('a spec-based bath heater uses heater modes independently of the light mode', async t => {
  const { miot } = await fixture(t);
  const device = new BathHeaterDevice(miot, 'Test', logger);
  const mode = new MiotProperty('ptc-bath-heater:mode', 3, 1, '', 'Mode', 'uint8');
  miot.allPropertiesMap[mode.getName()] = mode;
  mode.updateInternalValue(3);
  assert.equal(device.isBathHeaterEnabled(), undefined);
  mode.setValueList([{ value: 3, description: 'Heat' }, { value: 8, description: 'Idle' }]);
  assert.equal(device.isBathHeaterEnabled(), true);
  mode.updateInternalValue(8);
  assert.equal(device.isBathHeaterEnabled(), false);
  assert.equal(device.idleModeValue(), 8);
});
