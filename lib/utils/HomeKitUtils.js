class HomeKitUtils {

  // HomeKit waits for this promise. Keep MIoT response objects out of the
  // characteristic value and map transport failures to a HAP status.
  static bindSetter(target, handler) {
    const { HapStatusError, HAPStatus } = target.api.hap;
    return async (value) => {
      try {
        await handler.call(target, value);
      } catch (error) {
        if (error instanceof HapStatusError) throw error;
        throw new HapStatusError(HAPStatus.SERVICE_COMMUNICATION_FAILURE);
      }
    };
  }

  // Every slider write in a burst waits for the same final device command.
  static debounceWrite(target, key, delayMs, callback) {
    let pending = target[key];
    if (pending) {
      clearTimeout(pending.timer);
    } else {
      pending = {};
      pending.promise = new Promise((resolve, reject) => {
        pending.resolve = resolve;
        pending.reject = reject;
      });
      target[key] = pending;
    }
    pending.timer = setTimeout(() => {
      delete target[key];
      Promise.resolve().then(callback).then(pending.resolve, pending.reject);
    }, delayMs);
    return pending.promise;
  }

  static sanitizeHomeKitName(name) {
    // Returns a name containing only allowed HomeKit device name characters
    return name.replace(/[^\p{L}\p{N} ']/ug, '').replace(/^[ ']*/, '').replace(/[ ']*$/, '') || 'Unnamed';
  }

}

module.exports = HomeKitUtils;
