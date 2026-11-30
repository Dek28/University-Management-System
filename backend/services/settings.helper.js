const SystemSetting = require('../models/SystemSetting');

/** Reads a setting value, falling back to a default (settings are optional configuration, not required rows). */
async function getSetting(key, fallback) {
  const s = await SystemSetting.findOne({ key });
  return s?.value ?? fallback;
}

module.exports = { getSetting };
