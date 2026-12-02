/** Target description, execution guards and backup verification. Never prints credentials. */
const fs = require('fs');
const path = require('path');

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function describeTarget(uri, dbNameFromConnection) {
  let scheme = 'unknown'; let hosts = []; let dbName = dbNameFromConnection || '';
  try {
    const m = String(uri).match(/^(mongodb(?:\+srv)?):\/\/(?:[^@/]*@)?([^/?]+)(?:\/([^?]*))?/i);
    if (m) {
      scheme = m[1].toLowerCase();
      hosts = m[2].split(',').map((h) => h.replace(/:\d+$/, '').toLowerCase());
      if (!dbName) dbName = decodeURIComponent(m[3] || '');
    }
  } catch { /* keep defaults */ }
  const isAtlas = scheme === 'mongodb+srv' || hosts.some((h) => h.endsWith('.mongodb.net'));
  const isRemote = isAtlas || (hosts.length > 0 && !hosts.every((h) => LOCAL_HOSTS.has(h)));
  return {
    scheme, host: hosts[0] || '(unknown)', dbName, isAtlas, isRemote,
    environment: isAtlas ? 'MongoDB Atlas (remote)' : isRemote ? 'Remote MongoDB' : 'Local MongoDB',
    display: `${scheme}://<credentials hidden>@${hosts.join(',') || '?'}/${dbName}`,
  };
}

/** Database names these scripts may modify. Anything else is refused (`allowDb` overrides it for isolated tests only). */
const ALLOWED_DB = /^sos_ums(_[a-z0-9]+)?$/;

/**
 * Returns the problems that forbid a mutating run. Empty list = allowed. A dry run (no `execute`) is always allowed.
 * flags: { execute, expectDb, confirmProduction, backupPath, backupMaxAgeHours }
 */
function checkExecution(target, flags = {}, { allowDb } = {}) {
  const problems = [];
  if (!flags.execute) return problems;
  const allowed = (allowDb || ALLOWED_DB).test(target.dbName);
  if (!target.dbName) problems.push('The connection string has no database name.');
  else if (!allowed) problems.push(`Refusing to modify database "${target.dbName}": only databases named sos_ums or sos_ums_<suffix> are allowed.`);
  if (!flags.expectDb) problems.push(`Add --expect-db ${target.dbName || '<name>'} to confirm the database you intend to modify.`);
  else if (flags.expectDb !== target.dbName) problems.push(`--expect-db "${flags.expectDb}" does not match the connected database "${target.dbName}".`);
  if (target.isRemote) {
    if (flags.confirmProduction !== target.dbName) problems.push(`Remote database: add --confirm-production ${target.dbName} to confirm.`);
    const b = verifyBackup(flags.backupPath, target.dbName, flags.backupMaxAgeHours);
    if (!b.ok) problems.push(`Remote database: a verified backup is required. ${b.reason}`);
  }
  return problems;
}

/** A backup is valid when `npm run demo:backup` produced it (manifest.json) for the same database, recently, with all files present. */
function verifyBackup(backupPath, dbName, maxAgeHours = 24, now = Date.now()) {
  if (!backupPath || backupPath === true) return { ok: false, reason: 'Pass --backup-path <folder created by npm run demo:backup>.' };
  const manifestFile = path.join(String(backupPath), 'manifest.json');
  if (!fs.existsSync(manifestFile)) return { ok: false, reason: `No manifest.json in ${backupPath}.` };
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8')); } catch { return { ok: false, reason: 'manifest.json is unreadable.' }; }
  if (manifest.database !== dbName) return { ok: false, reason: `The backup is of database "${manifest.database}", not "${dbName}".` };
  const ageH = (now - new Date(manifest.createdAt).getTime()) / 3600000;
  const max = Number(maxAgeHours || 24);
  if (!(ageH >= -0.1 && ageH <= max)) return { ok: false, reason: `The backup is ${Math.round(ageH)} hours old (maximum ${max}).` };
  for (const [name, count] of Object.entries(manifest.collections || {})) {
    const f = path.join(String(backupPath), `${name}.jsonl`);
    if (!fs.existsSync(f)) return { ok: false, reason: `Backup file ${name}.jsonl is missing.` };
    if (count > 0 && fs.statSync(f).size === 0) return { ok: false, reason: `Backup file ${name}.jsonl is empty.` };
  }
  return { ok: true, manifest };
}

module.exports = { describeTarget, checkExecution, verifyBackup, ALLOWED_DB };
