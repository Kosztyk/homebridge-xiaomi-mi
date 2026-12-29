const assert = require('node:assert/strict');
const test = require('node:test');
const AccessoryFactory = require('../lib/factories/AccessoryFactory.js');
const DevTypes = require('../lib/constants/DevTypes.js');

const C = {
  Active: { INACTIVE: 0, ACTIVE: 1 },
  CurrentHeaterCoolerState: { INACTIVE: 0, IDLE: 1, HEATING: 2 },
  TargetHeaterCoolerState: { HEAT: 1 },
  CurrentHeatingCoolingState: { OFF: 0, HEAT: 1, COOL: 2 },
  TargetHeatingCoolingState: { OFF: 0, HEAT: 1, COOL: 2 },
  LockPhysicalControls: { CONTROL_LOCK_DISABLED: 0, CONTROL_LOCK_ENABLED: 1 },
  SwingMode: { SWING_DISABLED: 0, SWING_ENABLED: 1 },
  TemperatureDisplayUnits: { CELSIUS: 0 },
  HeatingThresholdTemperature: {}, CurrentTemperature: {}, TargetTemperature: {},
};
const HAPStatus = { SERVICE_COMMUNICATION_FAILURE: -70402 };
class HapStatusError extends Error {
  constructor(code) { super(); this.hapStatus = code; }
}
const isNoResponse = error => error instanceof HapStatusError && error.hapStatus === HAPStatus.SERVICE_COMMUNICATION_FAILURE;

// Capture the actual service bindings without adding Homebridge as a runtime dependency.
class Reading {
  onGet(fn) { this.read = fn; return this; }
  onSet(fn) { this.write = fn; return this; }
  setProps() { return this; }
  setValue(value) { this.value = value; return this; }
  updateValue(value) { this.value = value; return this; }
}
class Service {
  fields = new Map();
  getCharacteristic(type) {
    assert.ok(type, 'missing characteristic type');
    if (!this.fields.has(type)) this.fields.set(type, new Reading());
    return this.fields.get(type);
  }
  addCharacteristic(type) { return this.getCharacteristic(type); }
}
const api = {
  hap: {
    Service: { HeaterCooler: Service, Fanv2: Service, Thermostat: Service },
    Characteristic: C, HapStatusError, HAPStatus, Categories: {},
  },
  platformAccessory: class { addService() {} },
};

function fixture(type, target = true) {
  const device = {
    connected: true, on: true, heating: true, cooling: false,
    isConnected() { return this.connected; },
    isOn() { return this.on; },
    isHeating() { return this.heating; },
    isStatusHeating() { return this.heating; },
    isCooling() { return this.cooling; },
    getType: () => DevTypes.identifyDeviceBySpecType(type),
    supportsTargetTemperature: () => target,
    supportsTemperatureReporting: () => true,
    supportsChildLock: () => target,
    supportsSwingModes: () => type === 'Heater' && target,
    isChildLockActive: () => true,
    isFanSwingModeEnabled: () => true,
    getTargetTemperatureSafe: () => 25,
    getTemperature: () => 20,
    targetTemperatureRange: () => [10, 30, 1],
  };
  const accessory = AccessoryFactory.createAccessory('Test', device, 'uuid', { onlyMainService: true }, api, console);
  return { device, accessory, service: accessory.heaterService || accessory.thermostatService };
}

for (const [type, target] of [['Heater', true], ['Heater', false], ['Electric Blanket', true], ['Thermostat', true]]) {
  test(`${type} ${target ? 'with' : 'without'} temperature control reports No Response on disconnect and recovers`, async () => {
    const { device, accessory, service } = fixture(type, target);
    const power = type === 'Thermostat' ? C.TargetHeatingCoolingState : C.Active;
    accessory.updateAccessoryStatus();
    assert.equal(service.getCharacteristic(power).read(), 1);
    const readings = [...service.fields.values()].filter(field => field.read);
    const connected = readings.map(field => field.read());
    device.connected = false;
    assert.doesNotThrow(() => accessory.updateAccessoryStatus());
    for (const field of readings) {
      assert.throws(field.read, isNoResponse);
      assert.ok(isNoResponse(field.value), 'pushed a fallback value instead of a communication error');
      if (field.write) await assert.rejects(async () => field.write(0), isNoResponse);
    }
    device.connected = true;
    accessory.updateAccessoryStatus();
    assert.deepEqual(readings.map(field => field.value), connected);
    device.on = false;
    device.heating = false;
    accessory.updateAccessoryStatus();
    assert.equal(service.getCharacteristic(power).read(), 0);
    assert.equal(service.getCharacteristic(power).value, 0);
  });
}

test('a connected thermostat keeps its Heat, Cool and idle state mappings', () => {
  const { device, accessory, service } = fixture('Thermostat');
  for (const [heating, cooling, expected] of [[true, false, 1], [false, true, 2], [false, false, 0]]) {
    Object.assign(device, { heating, cooling });
    accessory.updateAccessoryStatus();
    for (const type of [C.CurrentHeatingCoolingState, C.TargetHeatingCoolingState]) {
      assert.equal(service.getCharacteristic(type).read(), expected);
      assert.equal(service.getCharacteristic(type).value, expected);
    }
  }
});

test('refused heater settings and thermostat power commands reach the HomeKit setter', async () => {
  const fail = async () => { throw new Error('device refused'); };
  const heater = fixture('Heater');
  heater.device.setOn = heater.device.setTargetTemperature = fail;
  await assert.rejects(heater.service.getCharacteristic(C.Active).write(0), isNoResponse);
  await assert.rejects(heater.service.getCharacteristic(C.HeatingThresholdTemperature).write(24), isNoResponse);
  const { device, service } = fixture('Thermostat');
  device.turnOnIfNecessary = fail;
  let started = false;
  device.startHeating = () => { started = true; };
  const mode = service.getCharacteristic(C.TargetHeatingCoolingState);
  await assert.rejects(mode.write(C.TargetHeatingCoolingState.HEAT), isNoResponse);
  assert.equal(started, false);
  device.turnOnIfNecessary = async () => {};
  device.startCooling = fail;
  await assert.rejects(mode.write(C.TargetHeatingCoolingState.COOL), isNoResponse);
});
