/**
 * Read-only status of the demo data.  Usage: npm run demo:status   (add --env production for the online database; add --json for raw output)
 */
const { start, table } = require('./demo/cli');

(async () => {
  const ctx = await start({ title: 'SOS UMS - demo data status', mutates: false });
  const { runStatus } = require('./demo/status');
  let code = 0;
  try {
    const s = await runStatus();
    if (ctx.args.json) console.log(JSON.stringify(s, null, 2));
    else {
      console.log(`Batches: ${s.batches.length}`);
      s.batches.forEach((b) => console.log(`  ${b.batchId}  ${b.status.padEnd(15)} created ${new Date(b.createdAt).toISOString()}  ${b.completedAt ? `completed ${new Date(b.completedAt).toISOString()}` : ''}${b.cleanedAt ? `  cleaned ${new Date(b.cleanedAt).toISOString()}` : ''}${b.error ? `  note: ${b.error}` : ''}`));
      console.log(`\nRegistered demo records still in the database: ${s.existingTotal}`);
      if (s.existingTotal) console.log(table(s.existingCounts));
      if (Object.keys(s.missingFromRegistry).length) { console.log('\nRegistered but no longer present (deleted outside the cleanup tool):'); console.log(table(s.missingFromRegistry)); }
      console.log(`\nOrphaned references: ${s.orphans.length}`);
      s.orphans.forEach((o) => console.log(`  - ${o.model}.${o.path} -> ${o.target}: ${o.missing} missing`));
      console.log('\nConsistency checks:');
      s.checks.forEach((c) => console.log(`  [${c.ok ? 'OK ' : 'BAD'}] ${c.check} (${c.checked} checked, ${c.problems} problems)`));
      console.log(`\nOverall: ${s.healthy ? 'HEALTHY' : 'NEEDS ATTENTION'}`);
    }
    if (!s.healthy) code = 1;
  } catch (err) { console.error(err.stack); code = 1; }
  await ctx.disconnectDB();
  process.exit(code);
})().catch((e) => { console.error(e.message); process.exit(1); });
