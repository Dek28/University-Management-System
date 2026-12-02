/** Read-only export of every collection to JSON lines (extended JSON keeps ObjectIds and dates exact) plus a manifest the guards can verify. */
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

async function backupDatabase({ rootDir, log = () => {} } = {}) {
  const db = mongoose.connection.db;
  const { EJSON } = mongoose.mongo.BSON;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(rootDir || path.join(__dirname, '..', '..', 'backups'), `${mongoose.connection.name}-${stamp}`);
  fs.mkdirSync(dir, { recursive: true });
  const collections = {};
  for (const c of await db.listCollections({}, { nameOnly: true }).toArray()) {
    if (c.name.startsWith('system.')) continue;
    const out = fs.createWriteStream(path.join(dir, `${c.name}.jsonl`));
    let n = 0;
    for await (const doc of db.collection(c.name).find({})) { out.write(`${EJSON.stringify(doc, { relaxed: false })}\n`); n += 1; }
    await new Promise((resolve) => out.end(resolve));
    collections[c.name] = n;
    log(`  ${c.name}: ${n}`);
  }
  const manifest = { database: mongoose.connection.name, createdAt: new Date().toISOString(), tool: 'sos-ums demo:backup', collections };
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return { dir, manifest };
}

module.exports = { backupDatabase };
