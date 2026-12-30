'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const AccessoryFactory = require('../lib/factories/AccessoryFactory');
const DevTypes = require('../lib/constants/DevTypes');
const ModuleRegistry = require('../lib/factories/ModuleRegistry');

const C = {
  Active: { INACTIVE: 0, ACTIVE: 1 },
  CurrentHeaterCoolerState: { INACTIVE: 0, IDLE: 1, HEATING: 2, COOLING: 3 },
  TargetHeaterCoolerState: { AUTO: 0, HEAT: 1, COOL: 2 },
  TargetHeatingCoolingState: { HEAT: 1 },
  CurrentTemperature: {}, HeatingThresholdTemperature: {}, CoolingThresholdTemperature: {},
  TemperatureDisplayUnits: { CELSIUS: 0 },
  SwingMode: { SWING_DISABLED: 0, SWING_ENABLED: 1 },
  LockPhysicalControls: { CONTROL_LOCK_DISABLED: 0, CONTROL_LOCK_ENABLED: 1 },
};
const HAPStatus = { SERVICE_COMMUNICATION_FAILURE: -70402 };
class HapStatusError extends Error {
  constructor(code) { super(); this.hapStatus = code; }
}
const noResponse = error => error instanceof HapStatusError && error.hapStatus === HAPStatus.SERVICE_COMMUNICATION_FAILURE;

// Capture every push, including transient values that a later error could conceal.
class Field {
  updates = [];
  onGet(fn) { this.read = fn; return this; }
  onSet(fn) { this.write = fn; return this; }
  setValue() { return this; }
  setProps() { return this; }
  updateValue(value) { this.updates.push(value); return this; }
}
class HeaterCooler {
  fields = new Map();
  getCharacteristic(type) {
    assert.ok(type);
    if (!this.fields.has(type)) this.fields.set(type, new Field());
    return this.fields.get(type);
  }
  addCharacteristic(type) { return this.getCharacteristic(type); }
}
const api = {
  hap: { Service: { HeaterCooler }, Characteristic: C, HapStatusError, HAPStatus, Categories: {} },
  platformAccessory: class { addService() {} },
};

function fixture(type, optional) {
  const device = {
    connected: true, on: true, mode: 'heat', temperature: 23, writes: [],
    getType: () => DevTypes.identifyDeviceBySpecType(type),
    isConnected() { return this.connected; },
    isOn() { return this.on; },
    isBathHeaterEnabled() { return this.on; },
    isHeating() { return this.mode === 'heat'; },
    isCooling() { return this.mode === 'cool'; },
    isHeatModeEnabled() { return this.mode === 'heat'; },
    isCoolModeEnabled() { return this.mode === 'cool'; },
    isAutoModeEnabled() { return this.mode === 'auto'; },
    supportsTemperatureReporting: () => optional,
    supportsChildLock: () => optional,
    supportsVerticalSwing: () => optional,
    supportsTargetTemperature: () => optional,
    isVerticalSwingEnabled: () => true,
    isChildLockActive: () => true,
    targetTemperatureRange: () => [16, 32, 1],
    getTargetTemperatureSafe: () => 26,
    getTemperature() { return this.temperature; },
    setOn(value) { this.writes.push(value); },
    setBathHeaterEnabled(value) { this.writes.push(value); },
  };
  const accessory = AccessoryFactory.createAccessory('Test', device, 'uuid', { onlyMainService: true }, api, console);
  const service = accessory.airConditionerService || accessory.heaterService;
  return { device, accessory, service };
}

for (const [type, optional] of [
  ['Bath Heater', true], ['bath-heater', false], ['Water Heater', true],
  ['Air Conditioner', true], ['air-condition-outlet', false],
]) {
  test(type + ' reports No Response for reads, pushes and commands, then recovers', async () => {
    const { device, accessory, service } = fixture(type, optional);
    const power = service.getCharacteristic(C.Active);
    const current = service.getCharacteristic(C.CurrentHeaterCoolerState);
    const readings = [...service.fields.values()].filter(field => field.read);
    const online = readings.map(field => field.read());
    accessory.updateAccessoryStatus();
    assert.equal(power.read(), C.Active.ACTIVE);
    assert.equal(current.read(), C.CurrentHeaterCoolerState.HEATING);
    assert.deepEqual(readings.map(field => field.updates.at(-1)), online);
    for (const field of readings) field.updates.length = 0;
    device.connected = false;
    assert.doesNotThrow(() => accessory.updateAccessoryStatus());
    for (const field of readings) {
      assert.throws(field.read, noResponse);
      assert.equal(field.updates.length, 1);
      assert.ok(noResponse(field.updates[0]));
      if (field.write) await assert.rejects(field.write(0), noResponse);
    }
    assert.deepEqual(device.writes, []);
    device.connected = true;
    accessory.updateAccessoryStatus();
    assert.deepEqual(readings.map(field => field.updates.at(-1)), online);
    await power.write(C.Active.INACTIVE);
    assert.deepEqual(device.writes, [false]);
    device.on = false;
    device.mode = 'auto';
    accessory.updateAccessoryStatus();
    assert.equal(power.read(), C.Active.INACTIVE);
    assert.equal(power.updates.at(-1), C.Active.INACTIVE);
    assert.equal(current.updates.at(-1), C.CurrentHeaterCoolerState.IDLE);
  });
}

test('the dedicated Viomi E8 water heater uses the same service as the MIoT water-heater spec', () => {
  const WaterHeater = ModuleRegistry.loadModel('viomi.waterheater.e8');
  assert.equal(WaterHeater.prototype.getType(), DevTypes.identifyDeviceBySpecType('water-heater'));
  assert.equal(WaterHeater.prototype.getType(), DevTypes.BATH_HEATER);
});

test('AC restores the new mode and temperature after an outage, retaining target-only model support', () => {
  for (const optional of [true, false]) {
    const { device, accessory, service } = fixture('Air Conditioner', optional);
    device.connected = false;
    accessory.updateAccessoryStatus();
    device.connected = true;
    device.mode = 'cool';
    device.temperature = 20;
    accessory.updateAccessoryStatus();
    for (const [type, value] of [
      [C.CurrentHeaterCoolerState, C.CurrentHeaterCoolerState.COOLING],
      [C.TargetHeaterCoolerState, C.TargetHeaterCoolerState.COOL],
      [C.CurrentTemperature, optional ? 20 : 26],
    ]) {
      const field = service.getCharacteristic(type);
      assert.equal(field.read(), value);
      assert.equal(field.updates.at(-1), value);
    }
  }
});

test('optional humidity and AC filter readings cannot push a healthy state when offline', () => {
  for (const type of ['Air Conditioner', 'Bath Heater']) {
    const { device, accessory } = fixture(type, true);
    device.getRelativeHumidity = () => 55;
    accessory.currentRelativeHumidityCharacteristic = new Field();
    const pairs = [[accessory.currentRelativeHumidityCharacteristic, accessory.getCurrentRelativeHumidity, 55]];
    if (type === 'Air Conditioner') {
      C.FilterChangeIndication = { FILTER_OK: 0, CHANGE_FILTER: 1 };
      device.getFilterLifeLevel = () => 97;
      accessory.filterLifeLevelCharacteristic = new Field();
      accessory.filterChangeIndicationCharacteristic = new Field();
      pairs.push([accessory.filterLifeLevelCharacteristic, accessory.getFilterLifeLevel, 97],
        [accessory.filterChangeIndicationCharacteristic, accessory.getFilterChangeIndicationState, 0]);
    }
    device.connected = false;
    accessory.updateAccessoryStatus();
    for (const [field, getter] of pairs) {
      assert.throws(() => getter.call(accessory), noResponse);
      assert.ok(noResponse(field.updates.at(-1)));
    }
    device.connected = true;
    accessory.updateAccessoryStatus();
    for (const [field, getter, value] of pairs) {
      assert.equal(getter.call(accessory), value);
      assert.equal(field.updates.at(-1), value);
    }
  }
});

test('dehumidifier cannot report the initial 0% or minimum target in place of a reading', async () => {
  const MiotDevice = require('../lib/protocol/MiotDevice');
  const Events = require('../lib/constants/Events');
  const model = 'dmaker.derh.22l';
  const Device = ModuleRegistry.loadModel(model);
  const logger = { info() {}, debug() {}, deepDebug() {}, warn() {}, error: assert.fail };
  const miot = new MiotDevice('192.0.2.1', '00'.repeat(16), '1', model, 'Test', logger);
  miot.getDeviceInfo = () => ({ model });
  const device = new Device(miot, 'Test', logger);
  await device.initDevice();
  const characteristic = {
    ...C, CurrentRelativeHumidity: {}, RelativeHumidityDehumidifierThreshold: {},
    CurrentHumidifierDehumidifierState: { INACTIVE: 0, IDLE: 1, DEHUMIDIFYING: 3 },
    TargetHumidifierDehumidifierState: { DEHUMIDIFIER: 2 },
  };
  const bridge = { ...api, hap: { ...api.hap, Service: { HumidifierDehumidifier: HeaterCooler }, Characteristic: characteristic } };
  const cfg = { onlyMainService: true, childLockControl: false };
  device.accessoryWrapper = AccessoryFactory.createAccessory('Test', device, 'uuid', cfg, bridge, logger);
  const service = device.accessoryWrapper.dehumidifierService;
  const target = service.getCharacteristic(characteristic.RelativeHumidityDehumidifierThreshold);
  function unavailable() {
    assert.throws(target.read, noResponse);
    assert.ok(noResponse(target.updates.at(-1)));
  }
  miot.localConnected = true;
  miot.emit(Events.MIOT_DEVICE_CONNECTED, miot);
  unavailable();
  for (const humidity of [50, 30]) {
    device.targetHumidityProp().updateInternalValue(humidity);
    miot.emit(Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED, miot);
    assert.equal(target.read(), humidity);
    assert.equal(target.updates.at(-1), humidity);
    miot._disconnect();
    unavailable();
    miot.localConnected = true;
    miot.emit(Events.MIOT_DEVICE_CONNECTED, miot);
    unavailable();
  }
  device.targetHumidityProp().updateInternalValue(0);
  miot.emit(Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED, miot);
  unavailable();
});
