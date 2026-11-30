// Adds permissions introduced in Phase 4 to existing system roles (fresh installs get them from constants/roles.js).
module.exports = {
  id: '001-phase4-permissions',
  async up() {
    const Role = require('../models/Role');
    const add = {
      registrar: ['student.admission.approve', 'student.import'],
      admissions_officer: ['student.admission.approve', 'student.import', 'settings.view'],
    };
    for (const [key, perms] of Object.entries(add)) {
      await Role.updateOne({ key }, { $addToSet: { permissions: { $each: perms } } });
    }
  },
};
