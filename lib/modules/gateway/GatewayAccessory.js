let Service, Characteristic, Accessory, HapStatusError, HAPStatus;
const BaseAccessory = require('../../base/BaseAccessory.js');
const Constants = require('../../constants/Constants.js');
const DevTypes = require('../../constants/DevTypes.js');


class GatewayAccessory extends BaseAccessory {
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
    return DevTypes.GATEWAY;
  }


  /*----------========== INIT ACCESSORIES ==========----------*/

  initAccessories(name, uuid) {
    return [new Accessory(name, uuid, this.api.hap.Categories.BRIDGE)];
  }


  /*----------========== SETUP SERVICES ==========----------*/

  setupMainAccessoryService() {
    this.securitySystemService = new Service.SecuritySystem(this.getName(), 'securitySystemService');
    this.securitySystemService
      .getCharacteristic(Characteristic.SecuritySystemCurrentState)
      .onGet(this.getSecuritySystemCurrentState.bind(this));
    this.securitySystemService
      .getCharacteristic(Characteristic.SecuritySystemTargetState)
      .onGet(this.getSecuritySystemTargetState.bind(this))
      .onSet(this.bindSetter(this.setSecuritySystemTargetState));

    this.addAccessoryService(this.securitySystemService);
  }

  setupAdditionalAccessoryServices() {
    super.setupAdditionalAccessoryServices(); // make sure we call super
  }


  /*----------========== CREATE ADDITIONAL SERVICES ==========----------*/


  /*----------========== HOMEBRIDGE STATE SETTERS/GETTERS ==========----------*/

  getSecuritySystemCurrentState() {
    const state = Characteristic.SecuritySystemCurrentState;
    return this.getArmingState(state, state.DISARMED);
  }

  getSecuritySystemTargetState() {
    const state = Characteristic.SecuritySystemTargetState;
    return this.getArmingState(state, state.DISARM);
  }

  getArmingState(state, disarmed) {
    const device = this.requireConnectedDevice();
    if (device.isBasicArming()) return disarmed;
    if (device.isHomeArming()) return state.STAY_ARM;
    if (device.isAwayArming()) return state.AWAY_ARM;
    if (device.isSleepArming()) return state.NIGHT_ARM;
    throw new HapStatusError(HAPStatus.SERVICE_COMMUNICATION_FAILURE);
  }

  setSecuritySystemTargetState(state) {
    if (this.isMiotDeviceConnected()) {
      if (state == Characteristic.SecuritySystemTargetState.DISARM) {
        return this.getDevice().setBasicArming();
      } else if (state == Characteristic.SecuritySystemTargetState.STAY_ARM) {
        return this.getDevice().setHomeArming();
      } else if (state == Characteristic.SecuritySystemTargetState.AWAY_ARM) {
        return this.getDevice().setAwayArming();
      } else if (state == Characteristic.SecuritySystemTargetState.NIGHT_ARM) {
        return this.getDevice().setSleepArming();
      }
    } else {
      throw new HapStatusError(HAPStatus.SERVICE_COMMUNICATION_FAILURE);
    }
  }

  // ----- additional services


  /*----------========== STATUS ==========----------*/

  updateAccessoryStatus() {
    if (this.securitySystemService) {
      this.updateReading(this.securitySystemService.getCharacteristic(Characteristic.SecuritySystemCurrentState), this.getSecuritySystemCurrentState);
      this.updateReading(this.securitySystemService.getCharacteristic(Characteristic.SecuritySystemTargetState), this.getSecuritySystemTargetState);
    }

    super.updateAccessoryStatus();
  }


  /*----------========== MULTI-SWITCH SERVICE HELPERS ==========----------*/


  /*----------========== GETTERS ==========----------*/


  /*----------========== PROPERTY WRAPPERS ==========----------*/


  /*----------========== PROPERTY HELPERS ==========----------*/


  /*----------========== HELPERS ==========----------*/


}


module.exports = GatewayAccessory;
