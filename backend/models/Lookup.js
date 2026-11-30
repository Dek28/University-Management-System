const mongoose = require('mongoose');

const lookupSchema = new mongoose.Schema(
  {
    type: { type: String, required: true, trim: true, index: true },
    code: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    order: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

lookupSchema.index({ type: 1, code: 1 }, { unique: true });

module.exports = mongoose.model('Lookup', lookupSchema);
