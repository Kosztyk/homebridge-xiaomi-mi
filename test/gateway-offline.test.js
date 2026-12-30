'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const AccessoryFactory = require('../lib/factories/AccessoryFactory');
const ModuleRegistry = require('../lib/factories/ModuleRegistry');
const MiotDevice = require('../lib/protocol/MiotDevice');
const Events = require('../lib/constants/Events');

class HapStatusError extends Error {
  constructor(code) { super(); this.hapStatus = code; }
}
const noResponse = error => error instanceof HapStatusError && error.hapStatus === -70402;

class Field {
  updates = [];
  onGet(fn) { this.read = fn; return this; }
  onSet(fn) { this.write = fn; return this; }
  updateValue(value) { this.updates.push(value); }
}
class SecuritySystem {
  fields = new Map();
  getCharacteristic(type) {
    if (!this.fields.has(type)) this.fields.set(type, new Field());
    return this.fields.get(type);
  }
}
const C = {
  SecuritySystemCurrentState: { STAY_ARM: 0, AWAY_ARM: 1, NIGHT_ARM: 2, DISARMED: 3 },
  SecuritySystemTargetState: { STAY_ARM: 0, AWAY_ARM: 1, NIGHT_ARM: 2, DISARM: 3 },
};
const api = {
  hap: {
    Service: { SecuritySystem }, Characteristic: C,
    HapStatusError, HAPStatus: { SERVICE_COMMUNICATION_FAILURE: -70402 }, Categories: {},
  },
  platformAccessory: class { addService() {} },
};
const logger = { info() {}, debug() {}, deepDebug() {}, warn() {}, error: assert.fail };

async function gateway() {
  const model = 'lumi.gateway.mgl03';
  const miot = new MiotDevice('192.0.2.1', '00'.repeat(16), '1', model, 'Test', logger);
  miot.getDeviceInfo = () => ({ model });
  const Gateway = ModuleRegistry.loadModel(model);
  const device = new Gateway(miot, 'Test', logger);
  await device.initDevice();
  device.accessoryWrapper = AccessoryFactory.createAccessory('Test', device, 'uuid', { onlyMainService: true }, api, logger);
  const service = device.accessoryWrapper.securitySystemService;
  const current = service.getCharacteristic(C.SecuritySystemCurrentState);
  const target = service.getCharacteristic(C.SecuritySystemTargetState);
  function report(mode) {
    device.modeProp().updateInternalValue(mode);
    miot.emit(Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED, miot);
  }
  function check(expected) {
    for (const field of [current, target]) {
      if (expected === undefined) {
        assert.throws(field.read, noResponse);
        assert.ok(noResponse(field.updates.at(-1)));
      } else {
        assert.equal(field.read(), expected);
        assert.equal(field.updates.at(-1), expected);
      }
    }
  }
  miot.localConnected = true;
  miot.emit(Events.MIOT_DEVICE_CONNECTED, miot);
  return { miot, device, current, target, report, check };
}

test('gateway disconnect and reconnect never publish a false disarm for current or target state', async () => {
  const { miot, current, target, report, check } = await gateway();
  report(2);
  check(1); // away
  for (const local of [true, false]) {
    current.updates.length = target.updates.length = 0;
    miot.localConnected = !local;
    miot.reportedOffline = !local;
    miot.emit(Events.MIOT_DEVICE_DISCONNECTED, miot);
    check(undefined);
    await assert.rejects(target.write(C.SecuritySystemTargetState.DISARM), noResponse);
    miot.localConnected = true;
    miot.reportedOffline = false;
    miot.emit(Events.MIOT_DEVICE_CONNECTED, miot);
    check(undefined);
    for (const field of [current, target]) {
      assert.equal(field.updates.length, 2);
      assert.ok(field.updates.every(noResponse));
    }
    report(2);
    check(1);
  }
});

test('gateway requires a confirmed, recognized arming mode, including basic mode zero', async () => {
  const { device, report, check } = await gateway();
  check(undefined); // A new int32 property starts at zero.
  for (const [mode, state] of [[0, 3], [1, 0], [2, 1], [3, 2]]) {
    report(mode);
    check(state);
  }
  for (const invalid of [undefined, null, false, '0', 99]) {
    report(invalid);
    check(undefined);
  }
  report(0);
  check(3);
  device.modeProp().setValueList([]);
  report(-1); // A missing mode description also resolves to -1.
  check(undefined);
});

test('a late disarm acknowledgement from the old connection cannot change the confirmed alarm', async () => {
  const { miot, target, report, check } = await gateway();
  report(2);
  let reply;
  miot.setMiotProperties = () => new Promise(resolve => { reply = resolve; });
  const pending = target.write(C.SecuritySystemTargetState.DISARM);
  assert.equal(typeof reply, 'function');
  miot._disconnect();
  miot.localConnected = true;
  miot.emit(Events.MIOT_DEVICE_CONNECTED, miot);
  report(2);
  reply([{ code: 0 }]);
  await assert.rejects(pending, noResponse);
  check(1);
});
