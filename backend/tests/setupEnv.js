process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://placeholder/test'; // replaced by the in-memory replica set
process.env.JWT_ACCESS_SECRET = 'test-secret-test-secret-test-secret-test-secret';
process.env.BCRYPT_ROUNDS = '4';
process.env.RATE_LIMIT_ENABLED = 'false';
process.env.MAX_LOGIN_ATTEMPTS = '3';
process.env.SEED_ADMIN_USERNAME = '';
process.env.SEED_ADMIN_PASSWORD = '';
process.env.MONGOMS_SYSTEM_BINARY_VERSION_CHECK = 'false';
// Use the locally installed mongod instead of downloading a binary.
if (!process.env.MONGOMS_SYSTEM_BINARY) {
  process.env.MONGOMS_SYSTEM_BINARY = process.env.MONGOD_PATH || 'C:\\Program Files\\MongoDB\\Server\\8.3\\bin\\mongod.exe';
}
