const mongoose = require('mongoose');

const counterSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  seq: { type: Number, default: 0 },
});

/** Atomically increments and returns the next number for `key` (safe under concurrency). */
counterSchema.statics.next = async function (key, session) {
  const doc = await this.findOneAndUpdate(
    { key },
    { $inc: { seq: 1 } },
    { returnDocument: 'after', upsert: true, session, setDefaultsOnInsert: true },
  );
  return doc.seq;
};

module.exports = mongoose.model('Counter', counterSchema);
