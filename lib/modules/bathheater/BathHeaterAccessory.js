let Service, Characteristic, Accessory;
const BaseAccessory = require('../../base/BaseAccessory.js');
const DevTypes = require('../../constants/DevTypes.js');


class BathHeaterAccessory extends BaseAccessory {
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
    return DevTypes.BATH_HEATER;
  }


  /*----------========== INIT ACCESSORIES ==========----------*/

  initAccessories(name, uuid) {
    return [new Accessory(name, uuid, this.api.hap.Categories.AIR_HEATER)];
  }


  /*----------========== SETUP SERVICES ==========----------*/

  setupMainAccessoryService() {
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

    if (this.getDevice().supportsTargetTemperature()) {
      this.heatingThresholdCharacteristic = this.heaterService.getCharacteristic(Characteristic.HeatingThresholdTemperature);
      this.heatingThresholdCharacteristic
        .onGet(this.getHeatingThresholdTemperature.bind(this))
        .onSet(this.bindSetter(this.setHeatingThresholdTemperature))
        .setProps({
          minValue: this.getDevice().targetTemperatureRange()[0],
          maxValue: this.getDevice().targetTemperatureRange()[1],
          minStep: this.getDevice().targetTemperatureRange()[2]
        });
    }

    this.heaterService
      .getCharacteristic(Characteristic.TemperatureDisplayUnits)
      .setProps({
        maxValue: Characteristic.TemperatureDisplayUnits.CELSIUS,
        validValues: [
          Characteristic.TemperatureDisplayUnits.CELSIUS
        ]
      })
      .setValue(Characteristic.TemperatureDisplayUnits.CELSIUS);

    this.addLockPhysicalControlsCharacteristic(this.heaterService);

    this.addAccessoryService(this.heaterService);
  }

  setupAdditionalAccessoryServices() {
    this.prepareLightService();

    super.setupAdditionalAccessoryServices(); // make sure we call super
  }


  /*----------========== CREATE ADDITIONAL SERVICES ==========----------*/

  prepareLightService() {
    if (this.getDevice().hasLightService()) {
      this.addLightService('lightService', this.getName() + ' Light', this.getDevice().getLightService());
    }
  }

  prepareModeControlServices() {
    super.prepareModeControlServices();

    if (this.getDevice().supportsHeaterMode()) {
      this.addPropWrapper('Heater Mode', this.getDevice().heaterModeProp(), this.getDevice().heatingProp(), null, null, null);
    }
  }

  prepareLightModeControlServices() {
    if (this.getDevice().supportsLightModes()) {
      this.addPropValueListWrapper('Light Mode', Properties.LIGHT_MODE, null);
    }
  }


  /*----------========== HOMEBRIDGE STATE SETTERS/GETTERS ==========----------*/

  getHeaterActiveState() {
    const active = this.requireConnectedDevice().isBathHeaterEnabled();
    if (active === true) return Characteristic.Active.ACTIVE;
    if (active === false) return Characteristic.Active.INACTIVE;
    const { HapStatusError, HAPStatus } = this.api.hap;
    throw new HapStatusError(HAPStatus.SERVICE_COMMUNICATION_FAILURE);
  }

  setHeaterActiveState(state) {
    return this.requireConnectedDevice().setBathHeaterEnabled(state === Characteristic.Active.ACTIVE);
  }

  getCurrentHeaterCoolerState() {
    return this.getHeaterActiveState() === Characteristic.Active.ACTIVE ? Characteristic.CurrentHeaterCoolerState.HEATING : Characteristic.CurrentHeaterCoolerState.IDLE;
  }

  getTargetHeaterCoolerState() {
    this.requireConnectedDevice();
    return Characteristic.TargetHeaterCoolerState.HEAT;
  }

  setTargetHeaterCoolerState(state) {
    this.getHeaterActiveState();
    return this.getDevice().startHeatingIfNecessary();
  }

  getCurrentRelativeHumidity() {
    return this.requireConnectedDevice().getRelativeHumidity();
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

  getLockPhysicalControlsState() {
    this.requireConnectedDevice();
    return super.getLockPhysicalControlsState();
  }


  /*----------========== STATUS ==========----------*/

  updateAccessoryStatus() {
    const service = this.heaterService;
    if (service) {
      this.updateReading(service.getCharacteristic(Characteristic.Active), this.getHeaterActiveState);
      this.updateReading(service.getCharacteristic(Characteristic.CurrentHeaterCoolerState), this.getCurrentHeaterCoolerState);
      this.updateReading(service.getCharacteristic(Characteristic.TargetHeaterCoolerState), this.getTargetHeaterCoolerState);
      if (this.heatingThresholdCharacteristic) {
        this.updateReading(this.heatingThresholdCharacteristic, this.getHeatingThresholdTemperature);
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


module.exports = BathHeaterAccessory;
