const mongoose = require('mongoose');
const env = require('./env');
const logger = require('../utilities/logger');

mongoose.set('strictQuery', true);

/**
 * Connects to MongoDB and verifies that it is a replica set (required for transactions).
 */
async function connectDB(uri = env.MONGODB_URI) {
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 8000,
    autoIndex: !env.isProd,
    // The driver otherwise loads `os` via dynamic import(), which fails inside Jest's CommonJS sandbox
    // and leaves the handshake metadata empty.
    runtimeAdapters: { os: require('os') },
  });
  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!hello.setName) {
    await mongoose.disconnect();
    throw new Error(
      'MongoDB is not running as a replica set. Transactions are required by SOS UMS. ' +
        'See README (MongoDB setup) or run "npm run db:start".',
    );
  }
  logger.info({ replicaSet: hello.setName }, 'MongoDB connected (replica set verified)');
  return mongoose.connection;
}

async function disconnectDB() {
  await mongoose.disconnect();
}

module.exports = { connectDB, disconnectDB };
