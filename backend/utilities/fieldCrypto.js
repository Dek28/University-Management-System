const crypto = require('crypto');
const env = require('../config/env');
const logger = require('./logger');

/**
 * Field-level encryption (AES-256-GCM) for confidential counseling notes.
 * Set FIELD_ENCRYPTION_KEY (64 hex characters) in production. Without it a key is derived from the JWT secret, which is
 * acceptable for development only: rotating the JWT secret would then make old notes unreadable.
 */
let key;
function getKey() {
  if (key) return key;
  const configured = process.env.FIELD_ENCRYPTION_KEY;
  if (configured) {
    if (!/^[0-9a-fA-F]{64}$/.test(configured)) throw new Error('FIELD_ENCRYPTION_KEY must be 64 hex characters');
    key = Buffer.from(configured, 'hex');
  } else {
    if (env.isProd) throw new Error('FIELD_ENCRYPTION_KEY is required in production');
    logger.warn('FIELD_ENCRYPTION_KEY is not set: deriving a development key from JWT_ACCESS_SECRET');
    key = crypto.createHash('sha256').update(`${env.JWT_ACCESS_SECRET}:field-encryption`).digest();
  }
  return key;
}

function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return { ciphertext: ciphertext.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64') };
}

function decrypt({ ciphertext, iv, tag }) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64')), decipher.final()]).toString('utf8');
}

module.exports = { encrypt, decrypt, assertConfigured: getKey };
