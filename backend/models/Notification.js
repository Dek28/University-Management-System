const mongoose = require('mongoose');

const { Schema } = mongoose;

/** In-app notification for one user. Created inside the same transaction as the event it reports. */
const notificationSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, required: true, maxlength: 60 },
  title: { type: String, required: true, maxlength: 160 },
  body: { type: String, maxlength: 500 },
  link: { type: String, maxlength: 200 },
  readAt: Date,
}, { timestamps: true });
notificationSchema.index({ user: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 180 }); // housekeeping: 180 days

module.exports = mongoose.model('Notification', notificationSchema);
