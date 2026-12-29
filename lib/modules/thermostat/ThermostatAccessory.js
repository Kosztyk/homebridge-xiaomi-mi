let Service, Characteristic, Accessory, HapStatusError, HAPStatus;
const BaseAccessory = require('../../base/BaseAccessory.js');
const DevTypes = require('../../constants/DevTypes.js');


class ThermostatAccessory extends BaseAccessory {
  constructor(name, device, uuid, config, api, logger) {

    Service = api.hap.Service;
    Characteristic = api.hap.Characteristic;
    Accessory = api.platformAccessory;
    HapStatusError = api.hap.HapStatusError;
    HAPStatus = api.hap.HAPStatus;

    super(name, device, uuid, config, api, logger);
  }


  /*----------========== INIT ==========----------*/

  initAccessoryObject() {
    super.initAccessoryObject();
  }


  /*----------========== ACCESSORY INFO ==========----------*/

  getAccessoryType() {
    return DevTypes.THERMOSTAT;
  }


  /*----------========== INIT ACCESSORIES ==========----------*/

  initAccessories(name, uuid) {
    return [new Accessory(name, uuid, this.api.hap.Categories.THERMOSTAT)];
  }


  /*----------========== SETUP SERVICES ==========----------*/

  setupMainAccessoryService() {
    this.thermostatService = new Service.Thermostat(this.getName(), 'thermostatService');

    this.thermostatService
      .getCharacteristic(Characteristic.CurrentHeatingCoolingState)
      .onGet(this.getCurrentHeatingCoolingState.bind(this));

    this.thermostatService
      .getCharacteristic(Characteristic.TargetHeatingCoolingState)
      .onGet(this.getTargetHeatingCoolingState.bind(this))
      .onSet(this.bindSetter(this.setTargetHeatingCoolingState))
      .setProps({
        maxValue: Characteristic.TargetHeatingCoolingState.COOL,
        validValues: [
          Characteristic.TargetHeatingCoolingState.OFF,
          Characteristic.TargetHeatingCoolingState.HEAT,
          Characteristic.TargetHeatingCoolingState.COOL,
        ],
      });

    this.addCurrentTemperatureCharacteristic(this.thermostatService);

    this.thermostatService
      .getCharacteristic(Characteristic.TargetTemperature)
      .onGet(this.getTargetTemperature.bind(this))
      .onSet(this.bindSetter(this.setTargetTemperature))
      .setProps({
        minValue: this.getDevice().targetTemperatureRange()[0],
        maxValue: this.getDevice().targetTemperatureRange()[1],
        minStep: this.getDevice().targetTemperatureRange()[2]
      });

    this.thermostatService
      .getCharacteristic(Characteristic.TemperatureDisplayUnits)
      .setProps({
        maxValue: Characteristic.TemperatureDisplayUnits.CELSIUS,
        validValues: [
          Characteristic.TemperatureDisplayUnits.CELSIUS
        ]
      })
      .setValue(Characteristic.TemperatureDisplayUnits.CELSIUS);

    this.addAccessoryService(this.thermostatService);
  }

  setupAdditionalAccessoryServices() {
    super.setupAdditionalAccessoryServices(); // make sure we call super
  }


  /*----------========== CREATE ADDITIONAL SERVICES ==========----------*/


  /*----------========== HOMEBRIDGE STATE SETTERS/GETTERS ==========----------*/

  getHeatingCoolingState(states) {
    const device = this.requireConnectedDevice();
    if (!device.isOn()) return states.OFF;
    if (device.isStatusHeating()) return states.HEAT;
    if (device.isCooling()) return states.COOL;
    return states.OFF;
  }

  getCurrentHeatingCoolingState() {
    return this.getHeatingCoolingState(Characteristic.CurrentHeatingCoolingState);
  }

  getTargetHeatingCoolingState() {
    return this.getHeatingCoolingState(Characteristic.TargetHeatingCoolingState);
  }

  async setTargetHeatingCoolingState(state) {
    const device = this.requireConnectedDevice();
    const states = Characteristic.TargetHeatingCoolingState;
    if (state === states.OFF) return device.setOn(false);
    if (state !== states.HEAT && state !== states.COOL) {
      throw new HapStatusError(HAPStatus.SERVICE_COMMUNICATION_FAILURE);
    }
    await device.turnOnIfNecessary();
    return state === states.HEAT ? device.startHeating() : device.startCooling();
  }

  getCurrentTemperature() {
    return this.requireConnectedDevice().getTemperature();
  }

  getTargetTemperature() {
    return this.requireConnectedDevice().getTargetTemperatureSafe();
  }

  setTargetTemperature(temp) {
    return this.requireConnectedDevice().setTargetTemperature(temp);
  }


  /*----------========== STATUS ==========----------*/

  updateAccessoryStatus() {
    const service = this.thermostatService;
    if (service) {
      this.updateReading(service.getCharacteristic(Characteristic.CurrentHeatingCoolingState), this.getCurrentHeatingCoolingState);
      this.updateReading(service.getCharacteristic(Characteristic.TargetHeatingCoolingState), this.getTargetHeatingCoolingState);
      this.updateReading(service.getCharacteristic(Characteristic.TargetTemperature), this.getTargetTemperature);
    }

    super.updateAccessoryStatus();
  }


  /*----------========== MULTI-SWITCH SERVICE HELPERS ==========----------*/


  /*----------========== GETTERS ==========----------*/


  /*----------========== PROPERTY WRAPPERS ==========----------*/


  /*----------========== PROPERTY HELPERS ==========----------*/


  /*----------========== HELPERS ==========----------*/


}


module.exports = ThermostatAccessory;
