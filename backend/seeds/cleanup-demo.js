/**
 * Demo data cleanup.  Usage (from the backend folder):
 *   npm run demo:cleanup                                preview (dry run, the default)
 *   npm run demo:cleanup -- --batch demo-20261202-ab12cd preview one batch
 *   npm run demo:cleanup -- --execute --expect-db sos_ums_dev
 *   npm run demo:cleanup -- --env production --execute --expect-db sos_ums --confirm-production sos_ums --backup-path backups/<folder>
 * Options: --batch <id[,id]> (default: all registered batches)  --keep-counters  --purge-audit
 * Deletes only records registered by the seeder (plus records created while using them). Aborts if real data is linked to demo data.
 */
const { start, table } = require('./demo/cli');

(async () => {
  const ctx = await start({ title: 'SOS UMS - demo data cleanup', mutates: true });
  const { runCleanup } = require('./demo/cleaner');
  const batchIds = ctx.args.batch ? String(ctx.args.batch).split(',').map((s) => s.trim()).filter(Boolean) : undefined;
  let code = 0;
  try {
    const r = await runCleanup({ batchIds, execute: ctx.execute, keepCounters: !!ctx.args.keepCounters, purgeAudit: !!ctx.args.purgeAudit, log: console.log });
    console.log(`\nBatches: ${r.batches.map((b) => `${b.batchId} (${b.status})`).join(', ') || 'none'}`);
    if (Object.keys(r.deleted).length) { console.log(`\n${ctx.execute ? 'Deleted' : 'Would delete'} per collection:`); console.log(table(r.deleted)); console.log(`Total: ${r.totalToDelete}`); }
    if (Object.keys(r.derived).length) { console.log('\nRecords created while using the demo data (included above):'); console.log(table(r.derived)); }
    if (r.blockers.length) { console.log('\nBLOCKERS - real or unclassified records linked to demo data:'); r.blockers.slice(0, 30).forEach((b) => console.log(`  - ${b.model} ${b.id}: ${b.reason}`)); }
    if (r.suspicious.length) { console.log('\nLook like demo data but are NOT registered (never deleted automatically):'); r.suspicious.slice(0, 30).forEach((b) => console.log(`  - ${b.model} ${b.label || b.id}`)); }
    if (r.note) console.log(`\n${r.note}`);
    if (r.aborted) { console.error(`\n${r.aborted}`); code = 1; }
    else if (ctx.execute) {
      console.log(`\nVerification: ${r.verified ? 'PASSED (no registered records or dangling references remain)' : 'FAILED'}`);
      if (r.counters.length) console.log(`Counters rewound: ${r.counters.filter((c) => c.rewound).length} of ${r.counters.length}`);
    }
  } catch (err) { console.error(`\n${err.stack}`); code = 1; }
  await ctx.disconnectDB();
  process.exit(code);
})().catch((e) => { console.error(e.message); process.exit(1); });
