const fs = require('fs').promises;
const ModuleRegistry = require('./ModuleRegistry.js');
const specCachePath = require('../utils/specCachePath.js');
const DevTypes = require('../constants/DevTypes.js');
const UnknownDevice = require('../modules/unknown/UnknownDevice.js');
const CustomDevice = require('../modules/custom/CustomDevice.js');
const GenericDevice = require('../modules/generic/GenericDevice.js');


class DeviceFactory {

  static async createDevice(miotDevice, specDir, name, isCustomAccessory, logger) {
    let deviceInstance = null;

    if (miotDevice && miotDevice.getModel()) {
      let deviceClass = null;

      logger.debug(`Creating device instance by model: ${miotDevice.getModel()}!`);

      if (isCustomAccessory) {
        deviceClass = await DeviceFactory.getCustomDeviceClass(miotDevice, specDir, logger);
      } else {
        deviceClass = await DeviceFactory.getDeviceClass(miotDevice, specDir, logger);
      }

      if (deviceClass) {
        deviceInstance = new deviceClass(miotDevice, name, logger);
      }
    }

    if (!deviceInstance) {
      logger.error(`Something went wrong. Could not create a miot device instance!`);
    }

    return deviceInstance;
  }

  static async getDeviceClass(miotDevice, specDir, logger) {
    let deviceClass = null;

    // Model and spec values can only select a bundled class by its exact key.
    try {
      deviceClass = ModuleRegistry.loadModel(miotDevice.getModel());
    } catch (err) {
      logger.warn(`Could not load model class: ${err.message}`);
    }

    if (!deviceClass) {
      logger.debug('Looking for a device type in the MIoT spec.');
      const devType = await DeviceFactory.identifyDeviceTypeByModel(miotDevice, specDir, logger);
      if (devType) {
        try {
          deviceClass = ModuleRegistry.loadDeviceType(devType);
        } catch (err) {
          logger.warn(`Could not load device type class: ${err.message}`);
        }
        if (deviceClass) {
          logger.info(`Using device type ${devType} from the MIoT spec. Some features may be unavailable.`);
        }
      }
    }

    // generic - if we have a miot spec and still no device class then use the generic device
    if (!deviceClass && miotDevice.getMiotSpec()) {
      logger.debug(`No dedicated device class exists yet! Got miot spec for device hence using the Generic device class!`);
      deviceClass = GenericDevice;
    }

    // unknown - use unknown class
    if (!deviceClass) {
      logger.debug(`No device class found! Falling back to UnknownDevice!`);
      deviceClass = UnknownDevice;
    }

    return deviceClass;
  }

  static async getCustomDeviceClass(miotDevice, specDir, logger) {
    logger.debug(`Custom accessory requires miot spec! Trying to fetch...`);
    try {
      await DeviceFactory._loadCachedMiotSpecIfAvailable(miotDevice, specDir, logger);
      await miotDevice.fetchMiotSpec(false);
    } catch (err) {
      logger.error(`A custom accessory requires the miot spec but fetch failed! Cannot create a custom accessory!`);
      logger.debug(`Error while trying to fetch miot spec: \n ${err} \n ${err.stack}`);
    }
    logger.debug(`Creating a custom device!`);
    return CustomDevice;
  }

  static async identifyDeviceTypeByModel(miotDevice, specDir, logger) {
    try {
      await DeviceFactory._loadCachedMiotSpecIfAvailable(miotDevice, specDir, logger);
      await miotDevice.fetchMiotSpec(false);

      logger.debug(`Using ${miotDevice.getType()} type and ${miotDevice.getDescription()} description for device identification!`);

      let identifiedDevType = DevTypes.identifyDeviceBySpecType(miotDevice.getType());

      if (!identifiedDevType) {
        identifiedDevType = DevTypes.identifyDeviceBySpecType(miotDevice.getDescription());
      }

      if (!identifiedDevType) {
        logger.debug(`Could not identify device!`);
      }

      return identifiedDevType;
    } catch (err) {
      logger.debug(`Failed to fetch miot spec, continuing without extended device info!`);
      logger.deepDebug(`Error while trying to fetch miot spec: \n ${err} \n ${err.stack}`);
    }
  }

  static async _loadCachedMiotSpecIfAvailable(miotDevice, specDir, logger) {
    if (miotDevice && !miotDevice.getMiotSpec()) {
      const fileName = specCachePath(specDir, miotDevice.getModel());
      if (!fileName) return;
      try {
        const cachedMiotSpec = await fs.readFile(fileName, 'utf8');
        if (cachedMiotSpec) {
          logger.debug(`Found cached miot spec for device: ${miotDevice.getModel()}`);
          miotDevice.setMiotSpec(JSON.parse(cachedMiotSpec));
        }
      } catch (err) {
        logger.debug('No cached miot spec found! Trying to fetch from https://miot-spec.org/');
      }
    }
  }

}

module.exports = DeviceFactory;
