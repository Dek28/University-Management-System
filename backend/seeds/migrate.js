const fs = require('fs');
const path = require('path');
const SystemSetting = require('../models/SystemSetting');
const logger = require('../utilities/logger');

/** Runs pending migrations in /migrations (sorted by file name) once each; applied ids are stored in systemSettings. */
async function migrate() {
  const dir = path.join(__dirname, '..', 'migrations');
  const applied = new Set((await SystemSetting.findOne({ key: 'appliedMigrations' }))?.value || []);
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort();
  for (const f of files) {
    const m = require(path.join(dir, f));
    if (applied.has(m.id)) continue;
    await m.up();
    applied.add(m.id);
    logger.info({ migration: m.id }, 'Migration applied');
  }
  await SystemSetting.updateOne({ key: 'appliedMigrations' }, { $set: { group: 'system', value: [...applied] } }, { upsert: true });
}

module.exports = migrate;
