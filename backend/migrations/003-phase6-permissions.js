// Phase 6 permissions for existing installs (fresh installs get them from constants/roles.js).
module.exports = {
  id: '003-phase6-permissions',
  async up() {
    const Role = require('../models/Role');
    await Role.updateOne({ key: 'dean' }, { $addToSet: { permissions: { $each: ['workflow.recommend', 'dropout.approve'] } } });
    await Role.updateOne({ key: 'student_affairs_officer' }, { $addToSet: { permissions: { $each: ['affairs.counseling.view', 'affairs.counseling.manage'] } } });
  },
};
