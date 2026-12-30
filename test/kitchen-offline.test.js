'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const AccessoryFactory = require('../lib/factories/AccessoryFactory.js');
const DevTypes = require('../lib/constants/DevTypes.js');
const { BUTTON_RESET_TIMEOUT } = require('../lib/constants/Constants.js');

const C = {
  On: 'On', ConfiguredName: 'ConfiguredName', StatusActive: 'StatusActive',
  StatusFault: { NO_FAULT: 0 }, StatusTampered: { NOT_TAMPERED: 0 },
  StatusLowBattery: { BATTERY_LEVEL_NORMAL: 0 },
  Active: { INACTIVE: 0, ACTIVE: 1 },
  CurrentHeaterCoolerState: { INACTIVE: 0, IDLE: 1, HEATING: 2 },
  TargetHeaterCoolerState: { HEAT: 1 },
  TargetHeatingCoolingState: { HEAT: 1 },
  CurrentTemperature: 'CurrentTemperature', HeatingThresholdTemperature: 'HeatingThresholdTemperature',
  TemperatureDisplayUnits: { CELSIUS: 0 },
};
class HapStatusError extends Error {
  constructor(code) { super(); this.hapStatus = code; }
}
const noResponse = error => error instanceof HapStatusError && error.hapStatus === -70402;

class Reading {
  updates = [];
  onGet(fn) { this.read = fn; return this; }
  onSet(fn) { this.write = fn; return this; }
  setProps() { return this; }
  setValue(value) { this.value = value; return this; }
  updateValue(value) { this.updates.push(value); return this; }
}
class Service {
  fields = new Map();
  addOptionalCharacteristic() {}
  setCharacteristic() { return this; }
  getCharacteristic(type) {
    assert.ok(type);
    if (!this.fields.has(type)) this.fields.set(type, new Reading());
    return this.fields.get(type);
  }
}
const api = {
  hap: {
    Service: { HeaterCooler: Service, Switch: Service, TemperatureSensor: Service },
    Characteristic: C, HapStatusError, HAPStatus: { SERVICE_COMMUNICATION_FAILURE: -70402 }, Categories: {},
  },
  platformAccessory: class {
    services = [];
    addService(s) { this.services.push(s); }
  },
};

function fixture(type, target = true, measured = true) {
  const device = {
    connected: true, heating: true, paused: false, temp: 75,
    getType: () => DevTypes.identifyDeviceBySpecType(type),
    isConnected() { return this.connected; },
    isHeating() { return this.heating; },
    isCooking() { return this.heating; },
    isActiveOrPaused() { return this.heating || this.paused; },
    supportsTemperatureReporting: () => measured,
    supportsTargetTemperature: () => target,
    getTemperature() { return this.temp; },
    getTargetTemperatureSafe: () => 90,
    targetTemperatureRange: () => [40, 100, 1],
  };
  const config = { onlyMainService: true, airFryerExposeSwitch: true };
  const accessory = AccessoryFactory.createAccessory('Kitchen', device, 'uuid', config, api, console);
  const fields = accessory.getAccessory().services.flatMap(service => [...service.fields.values()].filter(f => f.read));
  return { device, accessory, fields };
}

for (const [type, target, measured, count] of [
  ['Kettle', true, true, 5], ['Health Pot', false, true, 4],
  ['Oven', true, true, 6], ['Microwave Oven', false, false, 1],
  ['Air Fryer', true, true, 6], ['Air Fryer', true, false, 6], ['Air Fryer', false, false, 1],
  ['Cooker', false, false, 1], ['Pressure Cooker', false, false, 1],
]) {
  test(type + ' (target=' + target + ', measured=' + measured + ') rejects offline reads and writes, pushes only errors and recovers', async () => {
    const { device, accessory, fields } = fixture(type, target, measured);
    assert.equal(fields.length, count);
    accessory.updateAccessoryStatus();
    for (const field of fields) {
      assert.deepEqual(field.updates, [field.read()]);
      field.updates.length = 0;
    }

    device.connected = false;
    assert.doesNotThrow(() => accessory.updateAccessoryStatus());
    for (const field of fields) {
      assert.throws(field.read, noResponse);
      assert.equal(field.updates.length, 1);
      assert.ok(noResponse(field.updates[0]));
      if (field.write) await assert.rejects(field.write(0), noResponse);
    }

    Object.assign(device, { connected: true, heating: false, temp: 63 });
    accessory.updateAccessoryStatus();
    for (const field of fields) assert.equal(field.updates.at(-1), field.read());
    for (const service of accessory.getAccessory().services) {
      if (service.fields.has(C.On)) assert.equal(service.getCharacteristic(C.On).read(), false);
      if (service.fields.has(C.CurrentTemperature)) {
        assert.equal(service.getCharacteristic(C.CurrentTemperature).read(), measured ? 63 : 0);
      }
      if (service.fields.has(C.CurrentHeaterCoolerState)) {
        assert.notEqual(service.getCharacteristic(C.CurrentHeaterCoolerState).read(), C.CurrentHeaterCoolerState.HEATING);
      }
    }
  });
}

test('a late reset of the oven temperature control cannot clear No Response', async () => {
  const { accessory, device } = fixture('Oven');
  const active = accessory.ovenHeaterService.getCharacteristic(C.Active);
  await active.write(C.Active.INACTIVE);
  device.connected = false;
  accessory.updateAccessoryStatus();
  await new Promise(resolve => setTimeout(resolve, BUTTON_RESET_TIMEOUT + 25));
  assert.equal(active.updates.length, 2);
  assert.ok(active.updates.every(noResponse));
});

test('a paused air fryer stays active after reconnecting without claiming to heat', () => {
  const { accessory, device } = fixture('Air Fryer', true, false);
  device.connected = false;
  accessory.updateAccessoryStatus();
  Object.assign(device, { connected: true, heating: false, paused: true });
  accessory.updateAccessoryStatus();
  const heater = accessory.airFryerHeaterService;
  assert.equal(heater.getCharacteristic(C.Active).updates.at(-1), C.Active.ACTIVE);
  assert.equal(heater.getCharacteristic(C.CurrentHeaterCoolerState).updates.at(-1), C.CurrentHeaterCoolerState.INACTIVE);
  assert.equal(accessory.airFryerSwitchService.getCharacteristic(C.On).updates.at(-1), true);
});

test('the cooker temperature sensor reports No Response instead of zero on a disconnect', () => {
  const { accessory, device } = fixture('Cooker', false, true);
  device.monitorTemperatureProp = () => {};
  device.supportsBatteryLevelReporting = () => false;
  accessory.prepareTemperatureService();
  const temp = accessory.temperatureService.getCharacteristic(C.CurrentTemperature);
  assert.equal(temp.read(), 75);
  device.connected = false;
  accessory.updateAccessoryStatus();
  assert.throws(temp.read, noResponse);
  assert.ok(noResponse(temp.updates.at(-1)));
  Object.assign(device, { connected: true, temp: 62 });
  accessory.updateAccessoryStatus();
  assert.equal(temp.updates.at(-1), 62);
});

test('a coffee machine cannot switch to off while disconnected or waiting for power status', async () => {
  const MiotDevice = require('../lib/protocol/MiotDevice');
  const Model = require('../lib/factories/ModuleRegistry').loadModel('scishare.coffee.s1102');
  const Events = require('../lib/constants/Events');
  const logger = { info() {}, debug() {}, deepDebug() {}, warn() {}, error: assert.fail };
  const miot = new MiotDevice('192.0.2.1', '00'.repeat(16), '1', 'scishare.coffee.s1102', 'Test', logger);
  const device = new Model(miot, 'Test', logger);
  await device.initDevice();
  device.accessoryWrapper = AccessoryFactory.createAccessory('Test', device, 'uuid', { onlyMainService: true }, api, logger);
  const power = device.accessoryWrapper.coffeMachineSwitchService.getCharacteristic(C.On);
  miot.miCloud = { isLoggedIn: () => true };
  miot.miCloudDeviceInfo = { did: '1', model: 'scishare.coffee.s1102' };
  function report(on) {
    device.onProp().updateInternalValue(on);
    miot.emit(Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED, miot);
  }
  report(true);
  assert.equal(power.read(), true);
  miot.reportedOffline = true;
  miot.emit(Events.MIOT_DEVICE_DISCONNECTED, miot);
  assert.throws(power.read, noResponse);
  assert.ok(noResponse(power.updates.at(-1)));
  await assert.rejects(power.write(false), noResponse);
  miot.reportedOffline = false;
  miot.emit(Events.MIOT_DEVICE_CONNECTED, miot);
  assert.throws(power.read, noResponse);
  assert.ok(noResponse(power.updates.at(-1)));
  report(false);
  assert.equal(power.read(), false);
  assert.equal(power.updates.at(-1), false);
});
