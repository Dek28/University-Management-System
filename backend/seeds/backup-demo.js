/**
 * Read-only backup of the target database to backend/backups/<db>-<timestamp>/ (JSON lines + manifest.json).
 * Usage: npm run demo:backup -- --env production
 * The printed folder is what --backup-path expects for production seeding or cleanup. The folder holds real data: never commit it.
 */
const { start } = require('./demo/cli');

(async () => {
  const ctx = await start({ title: 'SOS UMS - database backup (read-only)', mutates: false });
  const { backupDatabase } = require('./demo/backup');
  let code = 0;
  try {
    const { dir, manifest } = await backupDatabase({ log: console.log });
    const total = Object.values(manifest.collections).reduce((a, n) => a + n, 0);
    console.log(`\nBackup written: ${dir}\nCollections: ${Object.keys(manifest.collections).length}, documents: ${total}`);
    console.log(`Use it with:  --backup-path "${dir}"`);
  } catch (err) { console.error(err.stack); code = 1; }
  await ctx.disconnectDB();
  process.exit(code);
})().catch((e) => { console.error(e.message); process.exit(1); });
