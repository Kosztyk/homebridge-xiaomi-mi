const BaseDevice = require('../../base/BaseDevice.js');
const Constants = require('../../constants/Constants.js');
const DevTypes = require('../../constants/DevTypes.js');
const PropFormat = require('../../constants/PropFormat.js');
const PropUnit = require('../../constants/PropUnit.js');
const PropAccess = require('../../constants/PropAccess.js');


class GatewayDevice extends BaseDevice {
  constructor(device, name, logger) {
    super(device, name, logger);
  }


  /*----------========== LIFECYCLE ==========----------*/

  initialPropertyFetchDone() {
    super.initialPropertyFetchDone();
  }


  /*----------========== DEVICE INFO ==========----------*/

  getType() {
    return DevTypes.GATEWAY;
  }

  getDeviceName() {
    return 'Unknown gateway device';
  }


  /*----------========== CONFIG ==========----------*/

  propertiesToMonitor() {
    return ['arming:arming-mode'];
  }


  /*----------========== VALUES ==========----------*/

  modeBasicArmingValue() {
    return this.getValueForMode('basic_arming');
  }

  modeHomeArmingValue() {
    return this.getValueForMode('home_arming');
  }

  modeAwayArmingValue() {
    return this.getValueForMode('away_arming');
  }

  modeSleepArmingValue() {
    return this.getValueForMode('sleep_arming');
  }


  /*----------========== PROPERTIES ==========----------*/

  //overrides
  modeProp() {
    return this.getProperty('arming:arming-mode');
  }


  //device specific


  /*----------========== ACTIONS ==========----------*/


  /*----------========== FEATURES ==========----------*/


  /*----------========== GETTERS ==========----------*/

  getMode() {
    const prop = this.modeProp();
    // The initial zero looks disarmed and -1 means a missing mode in the spec.
    if (!prop || prop.isValueInitial) return undefined;
    const mode = prop.getValue();
    return Number.isInteger(mode) && mode !== -1 ? mode : undefined;
  }


  /*----------========== SETTERS ==========----------*/


  /*----------========== CONVENIENCE ==========----------*/


  /*----------========== VALUE CONVENIENCE  ==========----------*/

  isBasicArming() {
    return this.getMode() === this.modeBasicArmingValue();
  }

  isHomeArming() {
    return this.getMode() === this.modeHomeArmingValue();
  }

  isAwayArming() {
    return this.getMode() === this.modeAwayArmingValue();
  }

  isSleepArming() {
    return this.getMode() === this.modeSleepArmingValue();
  }

  setBasicArming() {
    return this.setMode(this.modeBasicArmingValue());
  }

  setHomeArming() {
    return this.setMode(this.modeHomeArmingValue());
  }

  setAwayArming() {
    return this.setMode(this.modeAwayArmingValue());
  }

  setSleepArming() {
    return this.setMode(this.modeSleepArmingValue());
  }


  /*----------========== HELPERS ==========----------*/


}

module.exports = GatewayDevice;
