let Service, Characteristic, Accessory, HapStatusError, HAPStatus;
const BaseAccessory = require('../../base/BaseAccessory.js');
const Constants = require('../../constants/Constants.js');
const DevTypes = require('../../constants/DevTypes.js');


class VideoDoorbellAccessory extends BaseAccessory {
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
    return DevTypes.VIDEO_DOORBELL;
  }


  /*----------========== INIT ACCESSORIES ==========----------*/

  initAccessories(name, uuid) {
    return [new Accessory(name, uuid, this.api.hap.Categories.VIDEO_DOORBELL)];
  }


  /*----------========== SETUP SERVICES ==========----------*/

  setupMainAccessoryService() {
    this.motionSensorService = new Service.MotionSensor(this.getName(), 'motionSensorService');
    this.motionSensorService
      .getCharacteristic(Characteristic.MotionDetected)
      .onGet(this.getMotionDetected.bind(this));
    this.motionSensorService
      .getCharacteristic(Characteristic.StatusActive)
      .onGet(this.getStatusActive.bind(this));

    this.addAccessoryService(this.motionSensorService);
  }

  setupAdditionalAccessoryServices() {
    super.setupAdditionalAccessoryServices(); // make sure we call super
  }


  /*----------========== CREATE ADDITIONAL SERVICES ==========----------*/


  /*----------========== HOMEBRIDGE STATE SETTERS/GETTERS ==========----------*/

  getMotionDetected() {
    const motion = this.requireConnectedDevice().isMotionDetection();
    if (motion === true || motion === 1) return true;
    if (motion === false || motion === 0) return false;
    throw new HapStatusError(HAPStatus.SERVICE_COMMUNICATION_FAILURE);
  }

  getStatusActive() {
    return Boolean(this.isMiotDeviceConnected());
  }

  // ----- additional services


  /*----------========== STATUS ==========----------*/

  updateAccessoryStatus() {
    if (this.motionSensorService) {
      this.updateReading(this.motionSensorService.getCharacteristic(Characteristic.MotionDetected), this.getMotionDetected);
      this.motionSensorService.getCharacteristic(Characteristic.StatusActive).updateValue(this.getStatusActive());
    }

    super.updateAccessoryStatus();
  }


  /*----------========== MULTI-SWITCH SERVICE HELPERS ==========----------*/


  /*----------========== GETTERS ==========----------*/


  /*----------========== PROPERTY WRAPPERS ==========----------*/


  /*----------========== PROPERTY HELPERS ==========----------*/


  /*----------========== HELPERS ==========----------*/


}


module.exports = VideoDoorbellAccessory;
