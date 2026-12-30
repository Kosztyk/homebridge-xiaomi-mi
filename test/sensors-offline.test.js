'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const AccessoryFactory = require('../lib/factories/AccessoryFactory');
const ContactSensorDevice = require('../lib/modules/contactsensor/ContactSensorDevice');
const SubmersionSensorDevice = require('../lib/modules/submersionsensor/SubmersionSensorDevice');
const MotionSensorDevice = require('../lib/modules/motionsensor/MotionSensorDevice');
const VideoDoorbellDevice = require('../lib/modules/videodoorbell/VideoDoorbellDevice');
const MiotDevice = require('../lib/protocol/MiotDevice');
const MiotProperty = require('../lib/protocol/MiotProperty');
const Events = require('../lib/constants/Events');

class HapStatusError extends Error {
  constructor(code) { super(); this.hapStatus = code; }
}
const noResponse = error => error instanceof HapStatusError && error.hapStatus === -70402;

class Field {
  updates = [];
  onGet(read) { this.read = read; return this; }
  updateValue(value) { this.updates.push(value); }
  last() { return this.updates.at(-1); }
}
class Service {
  fields = new Map();
  getCharacteristic(type) {
    if (!this.fields.has(type)) this.fields.set(type, new Field());
    return this.fields.get(type);
  }
  addCharacteristic(type) { return this.getCharacteristic(type); }
}
const C = {
  ContactSensorState: { CONTACT_DETECTED: 0, CONTACT_NOT_DETECTED: 1 },
  LeakDetected: { LEAK_NOT_DETECTED: 0, LEAK_DETECTED: 1 },
  MotionDetected: {},
  StatusActive: {},
};
const api = {
  hap: {
    Service: { ContactSensor: Service, LeakSensor: Service, MotionSensor: Service }, Characteristic: C,
    HapStatusError, HAPStatus: { SERVICE_COMMUNICATION_FAILURE: -70402 }, Categories: {},
  },
  platformAccessory: class { addService() {} },
};
const logger = { info() {}, debug() {}, deepDebug() {}, warn() {}, error: assert.fail };

for (const [Sensor, key, service, type, alert] of [
  [ContactSensorDevice, 'magnet-sensor:contact-state', 'contactSensorService', C.ContactSensorState, false],
  [SubmersionSensorDevice, 'submersion-sensor:submersion-state', 'leakSensorService', C.LeakDetected, true],
  [MotionSensorDevice, 'motion-sensor:motion-state', 'motionSensorService', C.MotionDetected, true],
  [VideoDoorbellDevice, 'madv-doorbell:motion-detection', 'motionSensorService', C.MotionDetected, true],
]) {
  test(key + ' stays unavailable until a confirmed reading, including on reconnect', async () => {
    const detected = type === C.MotionDetected ? true : 1;
    const clear = type === C.MotionDetected ? false : 0;
    const miot = new MiotDevice('192.0.2.1', '00'.repeat(16), '1', 'mock.sensor', 'Test', logger);
    miot.getDeviceInfo = () => ({ model: 'mock.sensor' });
    const prop = new MiotProperty(key, 2, 1, '', 'Sensor', 'bool');
    miot.allPropertiesMap[key] = prop;
    const device = new Sensor(miot, 'Test', logger);
    await device.initDevice();
    device.accessoryWrapper = AccessoryFactory.createAccessory('Test', device, 'uuid', { onlyMainService: true }, api, logger);
    const sensor = device.accessoryWrapper[service];
    const reading = sensor.getCharacteristic(type);
    const active = sensor.getCharacteristic(C.StatusActive);
    function unavailable() {
      assert.throws(reading.read, noResponse);
      assert.ok(noResponse(reading.last()), 'disconnect must push a communication failure');
    }
    function report(value) {
      prop.updateInternalValue(value);
      miot.emit(Events.MIOT_DEVICE_ALL_PROPERTIES_UPDATED, miot);
    }
    miot.localConnected = true;
    miot.emit(Events.MIOT_DEVICE_CONNECTED, miot);
    unavailable(); // The initial false value is a placeholder.
    report(alert);
    assert.equal(reading.read(), detected);
    assert.equal(reading.last(), detected);
    for (const mode of ['local', 'cloud']) {
      const before = reading.updates.length;
      if (mode === 'local') miot.localConnected = false;
      else miot.reportedOffline = true;
      miot.emit(Events.MIOT_DEVICE_DISCONNECTED, miot);
      unavailable();
      assert.equal(active.last(), false);
      assert.equal(active.read(), false);
      miot.localConnected = true;
      miot.reportedOffline = false;
      miot.emit(Events.MIOT_DEVICE_CONNECTED, miot);
      unavailable(); // The transport can reconnect before the sensor replies.
      assert.ok(reading.updates.slice(before).every(noResponse));
      report(alert);
      assert.equal(reading.read(), detected);
      assert.equal(reading.last(), detected);
      assert.equal(active.last(), true);
    }
    for (const invalid of [undefined, null, 'invalid', 2]) {
      report(invalid);
      unavailable();
    }
    for (const value of [!alert, Number(!alert)]) {
      report(value);
      assert.equal(reading.read(), clear);
      assert.equal(reading.last(), clear);
    }
    report(Number(alert));
    assert.equal(reading.read(), detected);
    assert.equal(reading.last(), detected);
  });
}
