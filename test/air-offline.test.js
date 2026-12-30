'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const AccessoryFactory = require('../lib/factories/AccessoryFactory');
const AirMonitorDevice = require('../lib/modules/airmonitor/AirMonitorDevice');
const MiotDevice = require('../lib/protocol/MiotDevice');
const MiotProperty = require('../lib/protocol/MiotProperty');
const Events = require('../lib/constants/Events');

class HapStatusError extends Error {
  constructor(code) { super(); this.hapStatus = code; }
}
const noResponse = error => error instanceof HapStatusError && error.hapStatus === -70402;

class Reading {
  updates = [];
  onGet(fn) { this.read = fn; return this; }
  setProps() { return this; }
  updateValue(value) { this.updates.push(value); }
  check(expected) {
    if (expected === undefined) {
      assert.throws(this.read, noResponse);
      assert.ok(noResponse(this.updates.at(-1)), 'status update must report No Response');
    } else {
      assert.equal(this.read(), expected);
      assert.equal(this.updates.at(-1), expected);
    }
  }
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
const C = {
  StatusFault: { NO_FAULT: 0 }, StatusTampered: { NOT_TAMPERED: 0 },
  StatusActive: {}, StatusLowBattery: { BATTERY_LEVEL_NORMAL: 0 },
  CarbonDioxideDetected: { CO2_LEVELS_NORMAL: 0, CO2_LEVELS_ABNORMAL: 1 },
  CarbonDioxideLevel: {}, PM2_5Density: {}, PM10Density: {}, VOCDensity: {},
  AirQuality: { UNKNOWN: 0, EXCELLENT: 1, GOOD: 2, FAIR: 3, INFERIOR: 4, POOR: 5 },
};
const api = {
  hap: {
    Service: { CarbonDioxideSensor: Service, AirQualitySensor: Service }, Characteristic: C,
    HapStatusError, HAPStatus: { SERVICE_COMMUNICATION_FAILURE: -70402 }, Categories: {},
  },
  platformAccessory: class { addService() {} },
};
const logger = { info() {}, debug() {}, deepDebug() {}, warn() {}, error: assert.fail };

async function monitor(minimum = 0) {
  const miot = new MiotDevice('192.0.2.1', '00'.repeat(16), '1', 'mock.air', 'Test', logger);
  miot.getDeviceInfo = () => ({ model: 'mock.air' });
  function add(name, id, range, unit) {
    const key = 'environment:' + name + '-density';
    return miot.allPropertiesMap[key] = new MiotProperty(key, 2, id, '', name, 'float', ['read'], unit, range);
  }
  const co2 = add('co2', 1, [minimum, 9999, 1], 'ppm');
  const fine = add('pm2.5', 2);
  const coarse = add('pm10', 3);
  const voc = add('tvoc', 4, [0, 10, 0.001], 'mg/m3');
  const device = new AirMonitorDevice(miot, 'Test', logger);
  await device.initDevice();
  const config = { co2AbnormalThreshold: 850 };
  device.accessoryWrapper = AccessoryFactory.createAccessory('Test', device, 'uuid', config, api, logger);
  const { carbonDioxideService, airQualityService } = device.accessoryWrapper;
  const level = carbonDioxideService.getCharacteristic(C.CarbonDioxideLevel);
  const warning = carbonDioxideService.getCharacteristic(C.CarbonDioxideDetected);
  const active = carbonDioxideService.getCharacteristic(C.StatusActive);
  const air = [C.AirQuality, C.PM2_5Density, C.PM10Density, C.VOCDensity].map(type => airQualityService.getCharacteristic(type));
  function report(...values) {
    values.forEach((value, i) => [co2, fine, coarse, voc][i].updateInternalValue(value));
    miot.emit(Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED, miot);
  }
  miot.localConnected = true;
  miot.emit(Events.MIOT_DEVICE_CONNECTED, miot);
  return { miot, level, warning, active, air, report, co2 };
}

test('a CO2 warning and level never change to normal or zero during local and cloud outages', async () => {
  const { miot, warning, level, active, report } = await monitor();
  report(851);
  for (const local of [true, false]) {
    warning.check(1);
    level.check(851);
    warning.updates.length = level.updates.length = 0;
    if (local) miot._disconnect();
    else assert.throws(() => miot._isResponseValid({ code: -704042011 }));
    warning.check();
    level.check();
    active.check(false);
    miot.localConnected = true;
    miot.reportedOffline = false;
    miot.emit(Events.MIOT_DEVICE_CONNECTED, miot);
    warning.check();
    level.check();
    for (const field of [warning, level]) assert.ok(field.updates.every(noResponse));
    report(851);
    active.check(true);
    warning.check(1);
    level.check(851);
  }
  report(850);
  warning.check(0);
  level.check(850);
  report(0); // Some models allow a real zero. It must come from a report.
  warning.check(0);
  level.check(0);
});

test('CO2 requires a confirmed reading in the model range before reporting either characteristic', async () => {
  const { warning, level, report } = await monitor(400);
  warning.check();
  level.check();
  for (const invalid of [undefined, null, false, '700', NaN, Infinity, -1, 0, 399, 10000]) {
    report(invalid);
    warning.check();
    level.check();
  }
  report(400);
  warning.check(0);
  level.check(400);
});

test('air quality readings fail independently and a PM or VOC report cannot clear a CO2 error', async () => {
  const { miot, warning, level, air, report } = await monitor();
  report(1500, 60, 75, 0.5);
  air.forEach((field, i) => field.check([5, 60, 75, 500][i]));
  miot._disconnect();
  air.forEach(field => field.check());
  miot.localConnected = true;
  miot.emit(Events.MIOT_DEVICE_CONNECTED, miot);
  air.forEach(field => field.check());
  report(null, 0, 0, 0);
  warning.check();
  level.check();
  air.forEach((field, i) => field.check([1, 0, 0, 0][i]));
  report(1500, null, null, null);
  warning.check(1);
  air.forEach(field => field.check());
});

test('partial, reordered or failed property replies cannot substitute other values for CO2', async () => {
  const { miot, level, warning, report, co2 } = await monitor();
  const pm = 'environment:pm2.5-density';
  miot.setPropertiesToMonitor([co2.getName(), pm]);
  report(1800, 0);
  const cleanAir = { siid: 2, piid: 2, code: 0, value: 0 };
  const high = { siid: 2, piid: 1, code: 0, value: 1800 };
  for (const result of [[cleanAir], [{ value: 0 }], [{ code: -4001 }, cleanAir], [{ code: 0 }, cleanAir]]) {
    miot.getMiotProperties = async () => result;
    await miot.pollProperties();
    warning.check();
    level.check();
    miot.getMiotProperties = async () => [cleanAir, high];
    await miot.pollProperties();
    warning.check(1);
    level.check(1800);
  }
});

test('a late poll from a previous connection cannot clear a CO2 warning after reconnect', async () => {
  const { miot, level, warning, report, co2 } = await monitor();
  miot.setPropertiesToMonitor([co2.getName()]);
  report(1650);
  let reply;
  miot.getMiotProperties = () => new Promise(resolve => { reply = resolve; });
  const pending = miot.pollProperties();
  miot._disconnect();
  miot.localConnected = true;
  miot.emit(Events.MIOT_DEVICE_CONNECTED, miot);
  reply([{ code: 0, value: 500 }]);
  await assert.rejects(pending, /connection changed/i);
  warning.check();
  level.check();
  report(1650);
  warning.check(1);
  level.check(1650);
});
