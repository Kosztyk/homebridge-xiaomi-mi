'use strict';

const path = require('node:path');

// A MIoT model is a dotted identifier. Use the same rule for reads and writes.
module.exports = function specCachePath(dir, model) {
  if (!dir || typeof model !== 'string' || !/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/.test(model)) {
    return null;
  }
  return path.join(dir, model + '.spec.json');
};
