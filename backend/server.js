const env = require('./config/env');
const { connectDB } = require('./config/db');
const logger = require('./utilities/logger');
const app = require('./app');

(async () => {
  try {
    require('./utilities/fieldCrypto').assertConfigured(); // fail fast in production if the encryption key is missing/invalid
    await connectDB();
    app.listen(env.PORT, () => logger.info(`SOS UMS API listening on :${env.PORT} (docs: /api/docs)`));
    // Approved suspensions whose start date has arrived become effective (idempotent; also runs once at start-up).
    const runDue = () => require('./services/suspension.service').activateDue().catch((err) => logger.error({ err }, 'Suspension scheduler failed'));
    runDue();
    setInterval(runDue, 60 * 60 * 1000).unref();
  } catch (err) {
    logger.error({ err }, 'Failed to start server');
    process.exit(1);
  }
})();

process.on('unhandledRejection', (err) => logger.error({ err }, 'Unhandled rejection'));
