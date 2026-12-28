const ModuleRegistry = require('./ModuleRegistry.js');
const UnknownAccessory = require('../modules/unknown/UnknownAccessory.js');


class AccessoryFactory {

  static createAccessory(name, device, uuid, config, api, logger) {
    var accessoryClass = undefined;

    if (device) {
      accessoryClass = AccessoryFactory._getAccessoryClassByType(device.getType(), name, logger);
    }

    // unknown
    if (!accessoryClass) {
      logger.debug(`No accessory class found for the device! Falling back to UnknownAccessory!`);
      accessoryClass = UnknownAccessory;
    }

    return AccessoryFactory._createAccessoryByClass(accessoryClass, name, device, uuid, config, api, logger);
  }

  static createAccessoryByType(deviceType, name, device, uuid, config, api, logger) {
    var accessoryClass = undefined;

    if (deviceType) {
      accessoryClass = AccessoryFactory._getAccessoryClassByType(deviceType, name, logger);
    }

    return AccessoryFactory._createAccessoryByClass(accessoryClass, name, device, uuid, config, api, logger);
  }

  static _getAccessoryClassByType(deviceType, name, logger) {
    if (typeof deviceType !== 'string' || !deviceType) return undefined;
    try {
      return ModuleRegistry.loadAccessoryType(deviceType);
    } catch (err) {
      logger.warn(`Could not load accessory for ${name}: ${err.message}`);
    }
  }

  static _createAccessoryByClass(accessoryClass, name, device, uuid, config, api, logger) {
    let deviceAccessory = null;
    if (accessoryClass) {
      deviceAccessory = new accessoryClass(name, device, uuid, config, api, logger);
    }

    if (!deviceAccessory) {
      logger.error(`Something went wrong. Could not create a homekit accessory!`);
    }
    return deviceAccessory;
  }

}

module.exports = AccessoryFactory;
