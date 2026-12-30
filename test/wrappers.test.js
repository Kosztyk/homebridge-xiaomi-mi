'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const PropertyWrapper = require('../lib/wrappers/PropertyWrapper');
const PropValueListWrapper = require('../lib/wrappers/PropValueListWrapper');
const AngleButtonsWrapper = require('../lib/wrappers/AngleButtonsWrapper');
const OffDelayWrapper = require('../lib/wrappers/OffDelayWrapper');

class HapStatusError extends Error {
  constructor(status) {
    super();
    this.hapStatus = status;
  }
}

class Switch {
  constructor() { this.updates = []; }
  addOptionalCharacteristic() {}
  setCharacteristic() {}
  getCharacteristic() { return this; }
  onGet(handler) { this.read = handler; return this; }
  onSet(handler) { this.write = handler; return this; }
  updateValue(value) { this.updates.push(value); }
}

const api = { hap: {
  Service: { Switch },
  Characteristic: { On: 'On', ConfiguredName: 'ConfiguredName' },
  HapStatusError, HAPStatus: { SERVICE_COMMUNICATION_FAILURE: -70402 },
} };

function fixture(Wrapper, writeOnly = false) {
  const prop = {
    getName: () => 'mode',
    isReadable: () => !writeOnly,
    isWritable: () => true,
    isWriteOnly: () => writeOnly,
    getFormat: () => 'int',
    getValue: () => 10,
    getUnit: () => 'minutes',
    hasValueRange: () => false,
    getValueRange: () => [0, 100, 1],
    hasValueList: () => true,
    getValueList: () => [{ value: 10, description: 'Low' }, { value: 90, description: 'High' }],
  };
  const writes = [];
  const device = {
    isConnected: () => true,
    isDeviceOn: () => true,
    convertMinutesToUnit: value => value,
    async setPropertyValue(target, value) {
      writes.push([target.getName(), value]);
      throw new Error('device refused write');
    },
  };
  const services = [];
  const accessory = { addService: service => services.push(service), getService: () => undefined };
  const logger = { deepDebug() {}, debug() {}, warn() {} };
  const wrapper = new Wrapper('Mode', prop, device, accessory, api, logger);
  return { wrapper, services, device, writes };
}

const communicationError = error => error instanceof HapStatusError && error.hapStatus === -70402;

test('a linked power failure stops the target write and leaves the switch unchanged', async () => {
  const { wrapper, services, writes } = fixture(PropertyWrapper);
  wrapper.setLinkedProp({ getName: () => 'power', getFormat: () => 'bool', getValue: () => false });
  wrapper.setFixedValue(90);
  wrapper.prepareWrapper();
  await assert.rejects(services[0].write(true), communicationError);
  assert.deepEqual(writes, [['power', true]]);
  assert.deepEqual(services[0].updates, []);
});

test('value-list and angle switches propagate device errors before changing HomeKit state', async () => {
  for (const Wrapper of [PropertyWrapper, PropValueListWrapper, AngleButtonsWrapper]) {
    const { wrapper, services, writes, device } = fixture(Wrapper);
    wrapper.prepareWrapper();
    await assert.rejects(services[1].write(true), communicationError);
    assert.deepEqual(writes, [['mode', 90]]);
    assert.deepEqual(services.map(service => service.updates), [[], []]);

    device.setPropertyValue = async () => [{ code: 0 }];
    assert.equal(await services[1].write(true), undefined);
    assert.deepEqual(services.map(service => service.updates), [[false], [true]]);
  }
});

test('write-only switches propagate refusal through their momentary button callbacks', async () => {
  for (const Wrapper of [PropertyWrapper, PropValueListWrapper]) {
    const { wrapper, services, writes } = fixture(Wrapper, true);
    wrapper.prepareWrapper();
    await assert.rejects(services[1].write(true), communicationError);
    assert.deepEqual(writes, [['mode', 90]]);
    assert.deepEqual(services[1].updates, []);
  }
});

test('a failed slider write rejects all coalesced setters and sends only the last value', { timeout: 5000 }, async () => {
  await Promise.all([
    [PropertyWrapper, 'setPropBrightness'],
    [PropertyWrapper, 'setPropRotationSpeed'],
    [OffDelayWrapper, 'setOffDelayBrightness'],
  ].map(async ([Wrapper, method]) => {
    const { wrapper, writes } = fixture(Wrapper);
    const set = wrapper.bindSetter(wrapper[method]);
    await Promise.all([assert.rejects(set(30), communicationError), assert.rejects(set(60), communicationError)]);
    assert.deepEqual(writes, [['mode', 60]]);
  }));
});

test('range switches update the restore value only after an accepted write', async () => {
  const { wrapper, device } = fixture(PropertyWrapper);
  const set = wrapper.bindSetter(wrapper.setPropBrightnessSwitchOn);
  wrapper.lastValueRangeValue = null;
  await assert.rejects(set(false), communicationError);
  assert.equal(wrapper.lastValueRangeValue, null);
  const accepted = [];
  device.setPropertyValue = async (target, value) => {
    accepted.push(value);
    target.getValue = () => value;
  };
  await set(false);
  assert.equal(wrapper.lastValueRangeValue, 10);
  await set(true);
  assert.deepEqual(accepted, [0, 10]);
  assert.equal(wrapper.lastValueRangeValue, null);
});

test('mode, preheat and delay controls push No Response and recover their previous reading', () => {
  for (const Wrapper of [PropertyWrapper, PropValueListWrapper, AngleButtonsWrapper, OffDelayWrapper]) {
    const { wrapper, device, services } = fixture(Wrapper);
    if (Wrapper === OffDelayWrapper || Wrapper === PropertyWrapper) {
      Object.assign(wrapper.getProp(), { getFormat: () => 'bool', getValue: () => true });
    }
    assert.ok(wrapper.prepareWrapper());
    assert.ok(services.length);
    const before = services.map(s => s.read());
    device.isConnected = () => false;
    wrapper.updateWrapperStatus();
    for (const s of services) {
      assert.throws(s.read, communicationError);
      assert.ok(communicationError(s.updates.at(-1)));
    }
    device.isConnected = () => true;
    wrapper.updateWrapperStatus();
    assert.deepEqual(services.map(s => s.updates.at(-1)), before);
  }
});

test('the cooking complete monitor cannot indicate an idle state during a disconnect', () => {
  const Monitor = require('../lib/wrappers/PropertyMonitorWrapper');
  const { wrapper, device, services } = fixture(Monitor);
  class Occupancy extends Switch {
    addCharacteristic() { this.status = new Switch(); return this.status; }
    getCharacteristic(type) { return type === 'status' ? this.status : this; }
  }
  // The constructors resolve service classes from the supplied Homebridge API.
  const monitor = new Monitor('Cooking Complete', wrapper.getProp(), device, { addService: s => services.push(s), getService() {} },
    { hap: { ...api.hap, Service: { OccupancySensor: Occupancy }, Characteristic: {
      OccupancyDetected: { OCCUPANCY_DETECTED: 1, OCCUPANCY_NOT_DETECTED: 0 }, StatusActive: 'status',
    } } }, { warn() {}, deepDebug() {} });
  monitor.setFixedValue(10);
  assert.ok(monitor.prepareWrapper());
  const [field] = services;
  assert.equal(field.read(), 1);
  device.isConnected = () => false;
  monitor.updateWrapperStatus();
  assert.throws(field.read, communicationError);
  assert.ok(communicationError(field.updates.at(-1)));
  assert.equal(field.status.updates.at(-1), false);
  device.isConnected = () => true;
  monitor.updateWrapperStatus();
  assert.equal(field.updates.at(-1), 1);
});

test('optional alarm mode switches wait for a fresh property value on reconnect', () => {
  const { wrapper, services } = fixture(PropertyWrapper);
  const prop = wrapper.getProp();
  wrapper.setLinkedProp({ isValueInitial: true, getFormat: () => 'uint8' });
  prop.isValueInitial = true;
  assert.ok(wrapper.prepareWrapper());
  wrapper.updateWrapperStatus();
  for (const field of services) {
    assert.throws(field.read, communicationError);
    assert.ok(communicationError(field.updates.at(-1)));
  }
  prop.isValueInitial = false;
  wrapper.updateWrapperStatus();
  assert.deepEqual(services.map(s => s.read()), [true, false]);
  assert.deepEqual(services.map(s => s.updates.at(-1)), [true, false]);
});
