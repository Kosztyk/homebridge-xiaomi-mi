const assert = require('node:assert/strict');
const test = require('node:test');
const { setImmediate: nextTurn } = require('node:timers/promises');
const AbstractDevice = require('../lib/base/AbstractDevice.js');
const MiioProtocol = require('../lib/protocol/MiioProtocol.js');
const MiotDevice = require('../lib/protocol/MiotDevice.js');
const MiotAction = require('../lib/protocol/MiotAction.js');
const MiotProperty = require('../lib/protocol/MiotProperty.js');
const Events = require('../lib/constants/Events.js');
const Errors = require('../lib/utils/Errors.js');
const HomeKitUtils = require('../lib/utils/HomeKitUtils.js');
const LightService = require('../lib/services/LightService.js');
const RobotCleanerAccessory = require('../lib/modules/robotcleaner/RobotCleanerAccessory.js');

class Device extends AbstractDevice {}
class HapStatusError extends Error {
  constructor(code) { super(); this.hapStatus = code; }
}
const api = { hap: { HapStatusError, HAPStatus: { SERVICE_COMMUNICATION_FAILURE: -70402 } } };
const noResponse = error => error instanceof HapStatusError && error.hapStatus === -70402;

function fixture() {
  const traces = [];
  const logger = { debug: msg => traces.push(String(msg)), deepDebug() {} };
  const power = new MiotProperty('heater:on', 2, 1, '', 'On', 'bool');
  power.updateInternalValue(false);
  const start = new MiotAction('start-sweep', 2, 1);
  // Exercise the real protocol methods without opening a socket.
  const miot = Object.assign(Object.create(MiotDevice.prototype), {
    logger, deviceId: '123', localConnected: true, connectionGeneration: 0, shouldUseMiCloud: () => false,
    allPropertiesMap: { 'heater:on': power }, allActionsMap: { 'start-sweep': start },
    _getAllReadablePropNameChunks: () => [['heater:on']],
    getBeautifiedAllPropNameValues: () => '',
  });
  const device = new Device(miot, 'test', logger);
  return { miot, device, start, power, traces };
}

test('a successful action survives both a rejected follow-up poll and a synchronous poll error', async () => {
  const { miot, device, start, traces } = fixture();
  device._registerForActionExecuted(start);
  miot.miotAction = async () => ({ code: 0 });
  miot.pollProperties = async () => { await nextTurn(); throw Object.assign(new Error('poll timeout signed-url-secret'), { code: 'ETIMEDOUT' }); };
  assert.deepEqual(await device.fireAction(start), { code: 0 });
  await nextTurn();
  assert.ok(traces.some(text => text.includes('Property poll after action executed failed: ETIMEDOUT')));
  miot.pollProperties = () => { throw new Error('sync failure private-token'); };
  assert.deepEqual(await device.fireAction(start), { code: 0 });
  assert.ok(traces.some(text => text.includes('Property poll after action executed failed: request failed')));
  assert.doesNotMatch(traces.join(' '), /signed-url-secret|private-token/);
  let recovered = false;
  miot.pollProperties = async () => { recovered = true; };
  await device.fireAction(start);
  assert.equal(recovered, true);
});

test('refused, pending and malformed writes never replace a confirmed property or emit success', async () => {
  const { miot, device, power } = fixture();
  let writes = 0;
  miot.on(Events.MIOT_DEVICE_PROPERTY_VALUE_SET, () => writes++);
  for (const result of [undefined, null, [], {}, [null], [{ code: -4002 }], [{ code: 1 }], [{ value: true }]]) {
    miot.setMiotProperties = async () => result;
    await assert.rejects(device.setPropertyValue(power, true), /Invalid response/);
    assert.equal(power.getValue(), false);
    assert.equal(writes, 0);
  }
  miot.setMiotProperties = async () => [{ code: 0 }];
  await device.setPropertyValue(power, true);
  assert.equal(power.getValue(), true);
  assert.equal(writes, 1);
  assert.equal(miot._isResponseValid({ value: false }), true, 'legacy read replies still work');
});

test('a refused action never triggers a follow-up poll or a success event', async () => {
  const { miot, device, start } = fixture();
  device._registerForActionExecuted(start);
  let polls = 0;
  let actions = 0;
  miot.pollProperties = async () => polls++;
  miot.on(Events.MIOT_DEVICE_ACTION_EXECUTED, () => actions++);
  for (const result of [null, undefined, {}, { value: true }, { code: -4004 }, { code: 1 }]) {
    miot.miotAction = async () => result;
    await assert.rejects(device.fireAction(start), /Invalid response/);
  }
  assert.equal(polls, 0);
  assert.equal(actions, 0);
});

test('timeouts propagate to the caller, while HomeKit receives a communication error', async () => {
  const { device, miot, power, start } = fixture();
  const timeout = new Error('transport timeout');
  miot.miotAction = miot.setMiotProperties = async () => { throw timeout; };
  for (const command of [() => device.fireAction(start), () => device.setPropertyValue(power, true)]) {
    await assert.rejects(command(), error => error === timeout);
    await assert.rejects(HomeKitUtils.bindSetter({ api }, command)(true), noResponse);
  }
  assert.equal(power.getValue(), false);
  miot.localConnected = false;
  await assert.rejects(device.fireAction(start), /not connected/);
  await assert.rejects(device.setPropertyValue(power, true), /not connected/);
  await assert.rejects(device.setPropertyValue(null, true), /missing MIoT property/);
  await assert.rejects(device.fireAction(null), /missing MIoT action/);
});

test('an explicit offline reply marks a device unavailable while its session can still poll for recovery', async () => {
  const { device, miot, power } = fixture();
  let disconnects = 0;
  miot.on(Events.MIOT_DEVICE_DISCONNECTED, () => disconnects++);
  miot.getMiotProperties = async () => [{ code: -704042011 }];
  await assert.rejects(miot.pollProperties(), Errors.DeviceNotOnline);
  await assert.rejects(miot.pollProperties(), Errors.DeviceNotOnline);
  assert.equal(disconnects, 1);
  assert.equal(device.isConnected(), false);
  miot.getMiotProperties = async () => [{ code: 0, value: true }];
  await miot.pollProperties();
  assert.equal(device.isConnected(), true);
  assert.equal(power.getValue(), true);
});

test('HomeKit waits for the device and never treats the MIoT reply as a characteristic value', async () => {
  let finish;
  let completed = false;
  const command = HomeKitUtils.bindSetter({ api }, () => new Promise(resolve => { finish = resolve; }));
  const pending = command(true).then(value => { completed = true; return value; });
  await nextTurn();
  assert.equal(completed, false);
  finish([{ code: 0 }]);
  assert.equal(await pending, undefined);
  const hapError = new HapStatusError(-70410);
  await assert.rejects(HomeKitUtils.bindSetter({ api }, () => { throw hapError; })(1), error => error === hapError);
});

test('both color components wait for the same RGB write and a single change can retry', async () => {
  const colors = [];
  const light = Object.assign(Object.create(LightService.prototype), {
    api, getLogger: () => ({ debug() {} }), getBrightness: () => 100,
    getHue: () => 120, getSaturation: () => 100,
    setColor: async rgb => { colors.push(rgb); throw new Error('refused'); },
  });
  const hue = light.bindSetter(light.setHue);
  const saturation = light.bindSetter(light.setSaturation);
  await Promise.all([assert.rejects(hue(0), noResponse), assert.rejects(saturation(100), noResponse)]);
  assert.deepEqual(colors, [0xff0000]);
  light.setColor = async rgb => colors.push(rgb);
  await saturation(100);
  assert.deepEqual(colors, [0xff0000, 0x00ff00]);
});

test('the optional vacuum fan slider sends the advertised suction levels and reads them back', async () => {
  const { miot, device } = fixture();
  const prop = new MiotProperty('vacuum:suction-level', 2, 5, '', 'Suction', 'uint8',
    undefined, undefined, [], [{ value: 0 }, { value: 1 }, { value: 2 }]);
  const writes = [];
  miot.setMiotProperties = async ([request]) => { writes.push(request.value); return [{ code: 0 }]; };
  device.suctionLevelProp = () => prop;
  device.supportsSuctionLevelControl = () => true;
  const vacuum = Object.assign(Object.create(RobotCleanerAccessory.prototype), { getDevice: () => device });
  for (const percent of [33, 67, 100]) {
    await vacuum.setVacuumSuctionRotationSpeed(percent);
    assert.equal(vacuum.getVacuumSuctionRotationSpeed(), percent);
  }
  assert.deepEqual(writes, [0, 1, 2]);
});

test('timed-out handshakes reject the command without dispatching a late write', async () => {
  const target = { _promises: new Map(), _lastId: 0 };
  let attempts = 0;
  let sent = 0;
  const protocol = Object.assign(Object.create(MiioProtocol.prototype), {
    logger: { debug() {}, deepDebug() {} },
    getDevice: () => target,
    handshake: async () => {
      attempts++;
      throw Object.assign(new Error('handshake timeout'), { code: 'timeout' });
    },
    _send: async () => { sent++; },
  });
  await assert.rejects(protocol.send('test', 'set_properties', [], { retries: 1, timeout: 10 }), { code: 'timeout' });
  await nextTurn();
  assert.equal(attempts, 2);
  assert.equal(sent, 0);
  assert.equal(target._promises.size, 0);
});
