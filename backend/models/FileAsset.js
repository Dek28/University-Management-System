const mongoose = require('mongoose');

const fileAssetSchema = new mongoose.Schema(
  {
    storageKey: { type: String, required: true, unique: true },
    originalName: { type: String, required: true },
    mime: { type: String, required: true },
    size: { type: Number, required: true },
    sha256: { type: String, required: true },
    category: { type: String, default: 'general' },
    confidential: { type: Boolean, default: false },
    ownerType: String,
    ownerId: { type: mongoose.Schema.Types.ObjectId },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

fileAssetSchema.index({ ownerType: 1, ownerId: 1 });

module.exports = mongoose.model('FileAsset', fileAssetSchema);
