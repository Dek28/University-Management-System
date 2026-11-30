/**
 * Idempotent seed: permissions, roles, lookups, counters, super administrator.
 * Safe to run repeatedly. Never overwrites roles that already exist (admin edits are preserved),
 * except it adds missing permission keys to the catalogue.
 */
const Permission = require('../models/Permission');
const Role = require('../models/Role');
const User = require('../models/User');
const Lookup = require('../models/Lookup');
const SystemSetting = require('../models/SystemSetting');
const { PERMISSIONS } = require('../constants/permissions');
const { ROLES } = require('../constants/roles');
const { hashPassword } = require('../services/auth.service');
const logger = require('../utilities/logger');
const migrate = require('./migrate');
const seedAcademic = require('./academic.seed');
const seedExamFinance = require('./exam-finance.seed');

// From the dropdowns of "SOS University Admissions Form.xlsx" (sheets "Class 2026" / "PGD 2026").
const LOOKUPS = {
  sex: ['Male', 'Female'],
  sourceOfInformation: ['Students', 'Facebook', 'TikTok', 'Instagram', 'Friends', 'SOS Staff', 'SOSCHU Alumni', 'Others'],
  district: ['Abdiaziz', 'Bondhere', 'Daynile', 'Darusalam', 'Dharkenley', 'Hamar Jajab', 'Hamar Weyne', 'Hodan', 'Howl Wadag',
    'Huriwa', 'Kaxda', 'Karan', 'Shangani', 'Shibis', 'Waberi', 'Wadajir', 'Warta Nabada', 'Yaqshid', 'Others'],
  nationality: ['Somali'],
  certificateType: ['Secondary Certificate'],
  guardianRelationship: ['Father', 'Mother', 'Brother', 'Sister', 'Uncle', 'Aunt', 'Other'],
  modeOfStudy: ['Full time', 'Part time'],
  languageOfInstruction: ['English'],
  classYear: ['Foundation Year', 'Year One', 'Year Two', 'Year Three', 'Year Four'],
};

async function seed() {
  for (const p of PERMISSIONS) {
    await Permission.updateOne({ key: p.key }, { $set: p }, { upsert: true });
  }
  for (const r of ROLES) {
    const existing = await Role.findOne({ key: r.key });
    if (!existing) await Role.create({ ...r, isSystem: true });
    else if (r.key === 'super_admin') await Role.updateOne({ key: 'super_admin' }, { $set: { permissions: ['*'], isSystem: true } });
  }
  for (const [type, labels] of Object.entries(LOOKUPS)) {
    for (const [i, label] of labels.entries()) {
      await Lookup.updateOne({ type, code: label.toLowerCase().replace(/\s+/g, '_') }, { $setOnInsert: { label, order: i } }, { upsert: true });
    }
  }
  await SystemSetting.updateOne({ key: 'schemaVersion' }, { $setOnInsert: { group: 'system', value: 1 } }, { upsert: true });

  const { SEED_ADMIN_USERNAME: username, SEED_ADMIN_PASSWORD: pwd, SEED_ADMIN_EMAIL: email } = require('../config/env');
  const superRole = await Role.findOne({ key: 'super_admin' });
  if (username && pwd && !(await User.exists({ role: superRole._id }))) {
    await User.create({ username, fullName: 'System Administrator', email, passwordHash: await hashPassword(pwd), role: superRole._id, mustChangePassword: true });
    logger.info({ username }, 'Super administrator created (password change required at first login)');
  } else if (!(await User.exists({ role: superRole._id }))) {
    logger.warn('No Super Administrator exists. Set SEED_ADMIN_USERNAME/SEED_ADMIN_PASSWORD in .env and re-run the seed.');
  }
  await migrate();
  await seedAcademic();
  await seedExamFinance();
  logger.info('Seed complete');
}

module.exports = seed;

if (require.main === module) {
  const { connectDB, disconnectDB } = require('../config/db');
  connectDB()
    .then(seed)
    .then(() => disconnectDB())
    .catch((err) => { console.error(err); process.exit(1); });
}


