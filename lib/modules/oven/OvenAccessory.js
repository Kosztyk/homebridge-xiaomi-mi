let Service, Characteristic, Accessory;
const BaseAccessory = require('../../base/BaseAccessory.js');
const Constants = require('../../constants/Constants.js');
const DevTypes = require('../../constants/DevTypes.js');


class OvenAccessory extends BaseAccessory {
  constructor(name, device, uuid, config, api, logger) {

    Service = api.hap.Service;
    Characteristic = api.hap.Characteristic;
    Accessory = api.platformAccessory;

    super(name, device, uuid, config, api, logger);
  }


  /*----------========== INIT ==========----------*/

  initAccessoryObject() {
    super.initAccessoryObject();
  }


  /*----------========== ACCESSORY INFO ==========----------*/

  getAccessoryType() {
    return DevTypes.OVEN;
  }


  /*----------========== INIT ACCESSORIES ==========----------*/

  initAccessories(name, uuid) {
    return [new Accessory(name, uuid, this.api.hap.Categories.AIR_HEATER)];
  }


  /*----------========== SETUP SERVICES ==========----------*/

  setupMainAccessoryService() {
    this.ovenSwitchService = this.createStatefulSwitch(this.getName(), 'ovenSwitchService', this.isOvenOn, this.setOvenOn);
    this.addAccessoryService(this.ovenSwitchService);

    // if supports target temperature then additionally add a heater cooler service to set the temperature
    if (this.getDevice().supportsTargetTemperature()) {
      this.ovenHeaterService = new Service.HeaterCooler(this.getName(), 'ovenHeaterService');
      this.ovenHeaterService
        .getCharacteristic(Characteristic.Active)
        .onGet(this.getOvenHeaterActiveState.bind(this))
        .onSet(this.bindSetter(this.setOvenHeaterActiveState));

      this.ovenHeaterService
        .getCharacteristic(Characteristic.CurrentHeaterCoolerState)
        .onGet(this.getCurrentOvenHeaterCoolerState.bind(this))
        .setProps({
          maxValue: Characteristic.CurrentHeaterCoolerState.HEATING,
          validValues: [
            Characteristic.CurrentHeaterCoolerState.INACTIVE,
            Characteristic.CurrentHeaterCoolerState.HEATING
          ],
        });

      this.ovenHeaterService
        .getCharacteristic(Characteristic.TargetHeaterCoolerState)
        .onGet(this.getTargetOvenHeaterCoolerState.bind(this))
        .onSet(this.bindSetter(this.setTargetOvenHeaterCoolerState))
        .setProps({
          maxValue: Characteristic.TargetHeatingCoolingState.HEAT,
          validValues: [
            Characteristic.TargetHeaterCoolerState.HEAT
          ]
        });

      this.addCurrentTemperatureCharacteristic(this.ovenHeaterService);

      this.ovenHeaterService
        .getCharacteristic(Characteristic.HeatingThresholdTemperature)
        .onGet(this.getOvenHeatingThresholdTemperature.bind(this))
        .onSet(this.bindSetter(this.setOvenHeatingThresholdTemperature))
        .setProps({
          minValue: this.getDevice().targetTemperatureRange()[0],
          maxValue: this.getDevice().targetTemperatureRange()[1],
          minStep: this.getDevice().targetTemperatureRange()[2]
        });

      this.ovenHeaterService
        .getCharacteristic(Characteristic.TemperatureDisplayUnits)
        .setProps({
          maxValue: Characteristic.TemperatureDisplayUnits.CELSIUS,
          validValues: [
            Characteristic.TemperatureDisplayUnits.CELSIUS
          ]
        })
        .setValue(Characteristic.TemperatureDisplayUnits.CELSIUS);

      this.addAccessoryService(this.ovenHeaterService);
    }
  }

  setupAdditionalAccessoryServices() {
    this.prepareLeftTimeService();
    this.prepareCookingCompleteService();

    super.setupAdditionalAccessoryServices(); // make sure we call super
  }


  /*----------========== CREATE ADDITIONAL SERVICES ==========----------*/

  prepareLeftTimeService() {
    if (this.getDevice().supportsLeftTimeReporting()) {
      this.addPropMonitorWrapper('Left Time', this.getDevice().leftTimeProp(), null, null, null, null);
    }
  }

  prepareCookingCompleteService() {
    if (this.getDevice().supportsCookingCompleteStatus()) {
      this.addPropMonitorWrapper('Cooking Complete', this.getDevice().statusProp(), null, this.getDevice().statusCompletedValue(), null, null);
    }
  }


  /*----------========== HOMEBRIDGE STATE SETTERS/GETTERS ==========----------*/

  // switch service
  isOvenOn() {
    return this.requireConnectedDevice().isHeating();
  }

  setOvenOn(state) {
    return this.requireConnectedDevice().setCookingActive(state);
  }

  // The secondary HeaterCooler service adjusts temperature. Only the switch starts a cook.
  getOvenHeaterActiveState() {
    this.requireConnectedDevice();
    return Characteristic.Active.ACTIVE;
  }

  setOvenHeaterActiveState(state) {
    this.requireConnectedDevice();
    if (state === Characteristic.Active.INACTIVE) {
      setTimeout(() => {
        this.updateReading(this.ovenHeaterService.getCharacteristic(Characteristic.Active), this.getOvenHeaterActiveState);
      }, Constants.BUTTON_RESET_TIMEOUT);
    }
  }

  getCurrentOvenHeaterCoolerState() {
    return this.isOvenOn() ? Characteristic.CurrentHeaterCoolerState.HEATING : Characteristic.CurrentHeaterCoolerState.INACTIVE;
  }

  getTargetOvenHeaterCoolerState() {
    this.requireConnectedDevice();
    return Characteristic.TargetHeaterCoolerState.HEAT;
  }

  setTargetOvenHeaterCoolerState(state) {
    this.requireConnectedDevice();
  }

  getOvenHeatingThresholdTemperature() {
    return this.requireConnectedDevice().getTargetTemperatureSafe();
  }

  setOvenHeatingThresholdTemperature(temp) {
    return this.requireConnectedDevice().setTargetTemperature(temp);
  }

  getCurrentTemperature() {
    const device = this.requireConnectedDevice();
    return device.supportsTemperatureReporting() ? device.getTemperature() : device.getTargetTemperatureSafe();
  }


  /*----------========== STATUS ==========----------*/

  updateAccessoryStatus() {
    if (this.ovenSwitchService) {
      this.updateReading(this.ovenSwitchService.getCharacteristic(Characteristic.On), this.isOvenOn);
    }

    const service = this.ovenHeaterService;
    if (service) {
      this.updateReading(service.getCharacteristic(Characteristic.Active), this.getOvenHeaterActiveState);
      this.updateReading(service.getCharacteristic(Characteristic.CurrentHeaterCoolerState), this.getCurrentOvenHeaterCoolerState);
      this.updateReading(service.getCharacteristic(Characteristic.TargetHeaterCoolerState), this.getTargetOvenHeaterCoolerState);
      this.updateReading(service.getCharacteristic(Characteristic.HeatingThresholdTemperature), this.getOvenHeatingThresholdTemperature);
    }

    super.updateAccessoryStatus();
  }


  /*----------========== MULTI-SWITCH SERVICE HELPERS ==========----------*/


  /*----------========== GETTERS ==========----------*/


  /*----------========== PROPERTY WRAPPERS ==========----------*/


  /*----------========== PROPERTY HELPERS ==========----------*/


  /*----------========== HELPERS ==========----------*/


}


module.exports = OvenAccessory;
