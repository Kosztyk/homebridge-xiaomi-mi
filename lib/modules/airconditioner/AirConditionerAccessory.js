let Service, Characteristic, Accessory;
const BaseAccessory = require('../../base/BaseAccessory.js');
const DevTypes = require('../../constants/DevTypes.js');


class AirConditionerAccessory extends BaseAccessory {
  constructor(name, device, uuid, config, api, logger) {

    Service = api.hap.Service;
    Characteristic = api.hap.Characteristic;
    Accessory = api.platformAccessory;

    super(name, device, uuid, config, api, logger);
  }


  /*----------========== INIT ==========----------*/

  initAccessoryObject() {
    this.fanLevelControl = this.getConfigValue('fanLevelControl', false);
    this.swingControl = this.getConfigValue('swingControl', false);
    super.initAccessoryObject();
  }


  /*----------========== ACCESSORY INFO ==========----------*/

  getAccessoryType() {
    return DevTypes.AIR_CONDITIONER;
  }


  /*----------========== INIT ACCESSORIES ==========----------*/

  initAccessories(name, uuid) {
    return [new Accessory(name, uuid, this.api.hap.Categories.AIR_CONDITIONER)];
  }


  /*----------========== SETUP SERVICES ==========----------*/

  setupMainAccessoryService() {
    this.airConditionerService = new Service.HeaterCooler(this.getName(), 'airConditionerService');
    this.airConditionerService
      .getCharacteristic(Characteristic.Active)
      .onGet(this.getHeaterCoolerActiveState.bind(this))
      .onSet(this.bindSetter(this.setHeaterCoolerActiveState));

    this.airConditionerService
      .getCharacteristic(Characteristic.CurrentHeaterCoolerState)
      .onGet(this.getCurrentHeaterCoolerState.bind(this));

    this.airConditionerService
      .getCharacteristic(Characteristic.TargetHeaterCoolerState)
      .onGet(this.getTargetHeaterCoolerState.bind(this))
      .onSet(this.bindSetter(this.setTargetHeaterCoolerState));

    this.currentTemperatureCharacteristic = this.airConditionerService.getCharacteristic(Characteristic.CurrentTemperature);
    this.currentTemperatureCharacteristic.onGet(this.getCurrentTemperature.bind(this));

    this.airConditionerService
      .getCharacteristic(Characteristic.HeatingThresholdTemperature)
      .onGet(this.getHeatingThresholdTemperature.bind(this))
      .onSet(this.bindSetter(this.setHeatingThresholdTemperature))
      .setProps({
        minValue: this.getDevice().targetTemperatureRange()[0],
        maxValue: this.getDevice().targetTemperatureRange()[1],
        minStep: this.getDevice().targetTemperatureRange()[2]
      });

    this.airConditionerService
      .getCharacteristic(Characteristic.CoolingThresholdTemperature)
      .onGet(this.getCoolingThresholdTemperature.bind(this))
      .onSet(this.bindSetter(this.setCoolingThresholdTemperature))
      .setProps({
        minValue: this.getDevice().targetTemperatureRange()[0],
        maxValue: this.getDevice().targetTemperatureRange()[1],
        minStep: this.getDevice().targetTemperatureRange()[2]
      });

    this.airConditionerService
      .getCharacteristic(Characteristic.TemperatureDisplayUnits)
      .setProps({
        maxValue: Characteristic.TemperatureDisplayUnits.CELSIUS,
        validValues: [
          Characteristic.TemperatureDisplayUnits.CELSIUS
        ]
      })
      .setValue(Characteristic.TemperatureDisplayUnits.CELSIUS);

    this.addLockPhysicalControlsCharacteristic(this.airConditionerService);

    // if supports vertical swing then add them
    if (this.getDevice().supportsVerticalSwing()) {
      this.swingModeCharacteristic = this.airConditionerService.addCharacteristic(Characteristic.SwingMode);
      this.swingModeCharacteristic
        .onGet(this.getSwingModeState.bind(this))
        .onSet(this.bindSetter(this.setSwingModeState));
    }

    this.addAccessoryService(this.airConditionerService);
  }

  setupAdditionalAccessoryServices() {
    if (this.fanLevelControl) this.prepareFanLevelControlServices();
    if (this.swingControl) this.prepareSwingControlService();

    super.setupAdditionalAccessoryServices(); // make sure we call super
  }


  /*----------========== CREATE ADDITIONAL SERVICES ==========----------*/

  prepareSwingControlService() {
    if (this.getDevice().supportsVerticalSwing()) {
      this.addPropWrapper('Vertical Swing', this.getDevice().verticalSwingProp(), null, null, null, null);
    }
  }


  /*----------========== HOMEBRIDGE STATE SETTERS/GETTERS ==========----------*/

  getHeaterCoolerActiveState() {
    return this.requireConnectedDevice().isOn() ? Characteristic.Active.ACTIVE : Characteristic.Active.INACTIVE;
  }

  setHeaterCoolerActiveState(state) {
    return this.requireConnectedDevice().setOn(state === Characteristic.Active.ACTIVE);
  }

  getCurrentHeaterCoolerState() {
    const device = this.requireConnectedDevice();
    if (device.isHeating()) return Characteristic.CurrentHeaterCoolerState.HEATING;
    if (device.isCooling()) return Characteristic.CurrentHeaterCoolerState.COOLING;
    return Characteristic.CurrentHeaterCoolerState.IDLE;
  }

  getTargetHeaterCoolerState() {
    const device = this.requireConnectedDevice();
    if (device.isAutoModeEnabled()) return Characteristic.TargetHeaterCoolerState.AUTO;
    if (device.isHeatModeEnabled()) return Characteristic.TargetHeaterCoolerState.HEAT;
    if (device.isCoolModeEnabled()) return Characteristic.TargetHeaterCoolerState.COOL;
    return Characteristic.TargetHeaterCoolerState.AUTO;
  }

  setTargetHeaterCoolerState(state) {
    const device = this.requireConnectedDevice();
    if (state === Characteristic.TargetHeaterCoolerState.HEAT) return device.enableHeatMode();
    if (state === Characteristic.TargetHeaterCoolerState.COOL) return device.enableCoolMode();
    return device.enableAutoMode();
  }

  getCurrentRelativeHumidity() {
    return this.requireConnectedDevice().getRelativeHumidity();
  }

  getFilterLifeLevel() {
    this.requireConnectedDevice();
    return super.getFilterLifeLevel();
  }

  getFilterChangeIndicationState() {
    this.requireConnectedDevice();
    return super.getFilterChangeIndicationState();
  }

  getCurrentTemperature() {
    const device = this.requireConnectedDevice();
    // Some AC models expose only a target temperature.
    return device.supportsTemperatureReporting() ? device.getTemperature() : device.getTargetTemperatureSafe();
  }

  getHeatingThresholdTemperature() {
    return this.requireConnectedDevice().getTargetTemperatureSafe();
  }

  setHeatingThresholdTemperature(temp) {
    return this.requireConnectedDevice().setTargetTemperature(temp);
  }

  getCoolingThresholdTemperature() {
    return this.requireConnectedDevice().getTargetTemperatureSafe();
  }

  setCoolingThresholdTemperature(temp) {
    return this.requireConnectedDevice().setTargetTemperature(temp);
  }

  getSwingModeState() {
    return this.requireConnectedDevice().isVerticalSwingEnabled() ? Characteristic.SwingMode.SWING_ENABLED : Characteristic.SwingMode.SWING_DISABLED;
  }

  setSwingModeState(state) {
    return this.requireConnectedDevice().setVerticalSwingEnabled(state === Characteristic.SwingMode.SWING_ENABLED);
  }

  getLockPhysicalControlsState() {
    this.requireConnectedDevice();
    return super.getLockPhysicalControlsState();
  }


  /*----------========== STATUS ==========----------*/

  updateAccessoryStatus() {
    const service = this.airConditionerService;
    if (service) {
      this.updateReading(service.getCharacteristic(Characteristic.Active), this.getHeaterCoolerActiveState);
      this.updateReading(service.getCharacteristic(Characteristic.CurrentHeaterCoolerState), this.getCurrentHeaterCoolerState);
      this.updateReading(service.getCharacteristic(Characteristic.TargetHeaterCoolerState), this.getTargetHeaterCoolerState);
      this.updateReading(service.getCharacteristic(Characteristic.HeatingThresholdTemperature), this.getHeatingThresholdTemperature);
      this.updateReading(service.getCharacteristic(Characteristic.CoolingThresholdTemperature), this.getCoolingThresholdTemperature);
      if (this.swingModeCharacteristic) {
        this.updateReading(this.swingModeCharacteristic, this.getSwingModeState);
      }
    }

    super.updateAccessoryStatus();
  }


  /*----------========== MULTI-SWITCH SERVICE HELPERS ==========----------*/


  /*----------========== GETTERS ==========----------*/


  /*----------========== PROPERTY WRAPPERS ==========----------*/


  /*----------========== PROPERTY HELPERS ==========----------*/


  /*----------========== HELPERS ==========----------*/


}


module.exports = AirConditionerAccessory;
