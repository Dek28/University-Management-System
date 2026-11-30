const mongoose = require('mongoose');

const systemSettingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true },
    group: { type: String, required: true, index: true },
    value: { type: mongoose.Schema.Types.Mixed },
    description: String,
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

module.exports = mongoose.model('SystemSetting', systemSettingSchema);
