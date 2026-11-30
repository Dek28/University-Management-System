const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const FileAsset = require('../models/FileAsset');
const env = require('../config/env');
const AppError = require('../utilities/AppError');
const { sha256 } = require('../utilities/helpers');

const UPLOAD_ROOT = path.resolve(__dirname, '..', env.UPLOAD_DIR);

// Type is decided by file CONTENT (magic bytes), never by the client-supplied name or MIME type.
const SIGNATURES = [
  { mime: 'image/jpeg', ext: '.jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/png', ext: '.png', test: (b) => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'application/pdf', ext: '.pdf', test: (b) => b.slice(0, 5).toString('latin1') === '%PDF-' },
];
const KINDS = {
  photo: { allowed: ['image/jpeg', 'image/png'], maxBytes: 2 * 1024 * 1024 },
  document: { allowed: ['application/pdf', 'image/jpeg', 'image/png'], maxBytes: 5 * 1024 * 1024 },
};

function detect(buffer, kind) {
  const rules = KINDS[kind];
  if (!buffer?.length) throw AppError.badRequest('No file uploaded');
  if (buffer.length > rules.maxBytes) throw new AppError(413, 'FILE_TOO_LARGE', `File exceeds ${rules.maxBytes / 1024 / 1024} MB`);
  const sig = SIGNATURES.find((s) => s.test(buffer));
  if (!sig || !rules.allowed.includes(sig.mime)) throw new AppError(415, 'UNSUPPORTED_FILE_TYPE', `Allowed types: ${rules.allowed.join(', ')}`);
  return sig;
}

async function save(file, { kind, category, owner, uploadedBy, confidential = false }) {
  const sig = detect(file?.buffer, kind);
  const storageKey = `${new Date().getUTCFullYear()}/${crypto.randomUUID()}${sig.ext}`;
  const full = path.join(UPLOAD_ROOT, storageKey);
  await fs.promises.mkdir(path.dirname(full), { recursive: true });
  await fs.promises.writeFile(full, file.buffer, { flag: 'wx' });
  return FileAsset.create({
    storageKey, originalName: path.basename(file.originalname || 'upload').slice(0, 120), mime: sig.mime, size: file.buffer.length,
    sha256: sha256(file.buffer), category, confidential, ownerType: owner?.type, ownerId: owner?.id, uploadedBy: uploadedBy?._id,
  });
}

async function open(asset) {
  const full = path.join(UPLOAD_ROOT, asset.storageKey);
  if (!full.startsWith(UPLOAD_ROOT)) throw AppError.forbidden();
  try { await fs.promises.access(full); } catch { throw AppError.notFound('File is missing from storage'); }
  return fs.createReadStream(full);
}

async function readBuffer(asset) {
  return fs.promises.readFile(path.join(UPLOAD_ROOT, asset.storageKey));
}

module.exports = { save, open, readBuffer, detect, UPLOAD_ROOT };
