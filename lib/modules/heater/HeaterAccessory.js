let Service, Characteristic, Accessory;
const BaseAccessory = require('../../base/BaseAccessory.js');
const DevTypes = require('../../constants/DevTypes.js');


class HeaterAccessory extends BaseAccessory {
  constructor(name, device, uuid, config, api, logger) {

    Service = api.hap.Service;
    Characteristic = api.hap.Characteristic;
    Accessory = api.platformAccessory;

    super(name, device, uuid, config, api, logger);
  }


  /*----------========== INIT ==========----------*/

  initAccessoryObject() {
    this.offDelayControl = this.getConfigValue('offDelayControl', false);
    super.initAccessoryObject();
  }


  /*----------========== ACCESSORY INFO ==========----------*/

  getAccessoryType() {
    return DevTypes.HEATER;
  }


  /*----------========== INIT ACCESSORIES ==========----------*/

  initAccessories(name, uuid) {
    return [new Accessory(name, uuid, this.api.hap.Categories.AIR_HEATER)];
  }


  /*----------========== SETUP SERVICES ==========----------*/

  setupMainAccessoryService() {
    // if supports target temperature then use a heater cooler service
    if (this.getDevice().supportsTargetTemperature()) {
      this.heaterService = new Service.HeaterCooler(this.getName(), 'heaterService');
      this.heaterService
        .getCharacteristic(Characteristic.Active)
        .onGet(this.getHeaterActiveState.bind(this))
        .onSet(this.bindSetter(this.setHeaterActiveState));

      this.heaterService
        .getCharacteristic(Characteristic.CurrentHeaterCoolerState)
        .onGet(this.getCurrentHeaterCoolerState.bind(this))
        .setProps({
          maxValue: Characteristic.CurrentHeaterCoolerState.HEATING,
          validValues: [
            Characteristic.CurrentHeaterCoolerState.INACTIVE,
            Characteristic.CurrentHeaterCoolerState.IDLE,
            Characteristic.CurrentHeaterCoolerState.HEATING,
          ],
        });

      this.heaterService
        .getCharacteristic(Characteristic.TargetHeaterCoolerState)
        .onGet(this.getTargetHeaterCoolerState.bind(this))
        .onSet(this.bindSetter(this.setTargetHeaterCoolerState))
        .setProps({
          maxValue: Characteristic.TargetHeatingCoolingState.HEAT,
          validValues: [
            Characteristic.TargetHeaterCoolerState.HEAT
          ]
        });

      this.addCurrentTemperatureCharacteristic(this.heaterService);

      this.heaterService
        .getCharacteristic(Characteristic.HeatingThresholdTemperature)
        .onGet(this.getHeatingThresholdTemperature.bind(this))
        .onSet(this.bindSetter(this.setHeatingThresholdTemperature))
        .setProps({
          minValue: this.getDevice().targetTemperatureRange()[0],
          maxValue: this.getDevice().targetTemperatureRange()[1],
          minStep: this.getDevice().targetTemperatureRange()[2]
        });

      this.heaterService
        .getCharacteristic(Characteristic.TemperatureDisplayUnits)
        .setProps({
          maxValue: Characteristic.TemperatureDisplayUnits.CELSIUS,
          validValues: [
            Characteristic.TemperatureDisplayUnits.CELSIUS
          ]
        })
        .setValue(Characteristic.TemperatureDisplayUnits.CELSIUS);

    } else {
      // if not then use a fan service
      this.heaterService = new Service.Fanv2(this.getName(), 'heaterService');
      this.heaterService
        .getCharacteristic(Characteristic.Active)
        .onGet(this.getHeaterActiveState.bind(this))
        .onSet(this.bindSetter(this.setHeaterActiveState));
    }

    this.addLockPhysicalControlsCharacteristic(this.heaterService);

    // if supports swing modes then add them
    if (this.getDevice().supportsSwingModes()) {
      this.heaterService
        .addCharacteristic(Characteristic.SwingMode)
        .onGet(this.getSwingModeState.bind(this))
        .onSet(this.bindSetter(this.setSwingModeState));
    }

    this.addAccessoryService(this.heaterService);
  }

  setupAdditionalAccessoryServices() {
    if (this.offDelayControl) this.prepareOffDelayService();

    this.prepareFanService();

    super.setupAdditionalAccessoryServices(); // make sure we call super
  }


  /*----------========== CREATE ADDITIONAL SERVICES ==========----------*/

  prepareFanService() {
    if (this.getDevice().supportsFanOn()) {
      this.addPropWrapper('Fan', this.getDevice().fanOnProp(), this.getDevice().onProp(), null, null, null);
    }
  }


  /*----------========== HOMEBRIDGE STATE SETTERS/GETTERS ==========----------*/

  getHeaterActiveState() {
    return this.requireConnectedDevice().isOn() ? Characteristic.Active.ACTIVE : Characteristic.Active.INACTIVE;
  }

  setHeaterActiveState(state) {
    return this.requireConnectedDevice().setOn(state === Characteristic.Active.ACTIVE);
  }

  getCurrentHeaterCoolerState() {
    return this.requireConnectedDevice().isHeating() ? Characteristic.CurrentHeaterCoolerState.HEATING : Characteristic.CurrentHeaterCoolerState.IDLE;
  }

  getTargetHeaterCoolerState() {
    this.requireConnectedDevice();
    return Characteristic.TargetHeaterCoolerState.HEAT;
  }

  setTargetHeaterCoolerState(state) {
    return this.requireConnectedDevice().turnOnIfNecessary();
  }

  getCurrentTemperature() {
    return this.requireConnectedDevice().getTemperature();
  }

  getHeatingThresholdTemperature() {
    return this.requireConnectedDevice().getTargetTemperatureSafe();
  }

  setHeatingThresholdTemperature(temp) {
    return this.requireConnectedDevice().setTargetTemperature(temp);
  }

  getSwingModeState() {
    return this.requireConnectedDevice().isFanSwingModeEnabled() ? Characteristic.SwingMode.SWING_ENABLED : Characteristic.SwingMode.SWING_DISABLED;
  }

  setSwingModeState(state) {
    const device = this.requireConnectedDevice();
    return state === Characteristic.SwingMode.SWING_ENABLED ? device.enableFanSwingMode() : device.enableFanNotSwingMode();
  }

  getLockPhysicalControlsState() {
    this.requireConnectedDevice();
    return super.getLockPhysicalControlsState();
  }


  /*----------========== STATUS ==========----------*/

  updateAccessoryStatus() {
    const service = this.heaterService;
    if (service) {
      this.updateReading(service.getCharacteristic(Characteristic.Active), this.getHeaterActiveState);
      if (this.getDevice().supportsSwingModes()) {
        this.updateReading(service.getCharacteristic(Characteristic.SwingMode), this.getSwingModeState);
      }
      if (this.getDevice().supportsTargetTemperature()) {
        this.updateReading(service.getCharacteristic(Characteristic.CurrentHeaterCoolerState), this.getCurrentHeaterCoolerState);
        this.updateReading(service.getCharacteristic(Characteristic.TargetHeaterCoolerState), this.getTargetHeaterCoolerState);
        this.updateReading(service.getCharacteristic(Characteristic.HeatingThresholdTemperature), this.getHeatingThresholdTemperature);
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


module.exports = HeaterAccessory;
