// Academic Affairs may amend attendance after the lecturer edit window (fresh installs get it from constants/roles.js).
module.exports = {
  id: '002-attendance-amendment',
  async up() {
    await require('../models/Role').updateOne({ key: 'academic_affairs_officer' }, { $addToSet: { permissions: 'attendance.record' } });
  },
};
