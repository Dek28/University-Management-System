/**
 * Demo data seeder.  Usage (from the backend folder):
 *   npm run demo:seed                                   preview only (dry run, the default)
 *   npm run demo:seed -- --execute --expect-db sos_ums_dev
 *   npm run demo:seed -- --env production --execute --expect-db sos_ums --confirm-production sos_ums --backup-path backups/<folder>
 * Options: --students 300 --lecturers 20 --admin-staff 10 --attendance 2000 --invoices 300 --payments 250 --announcements 10 --events 8
 *          --seed 20260101 (reproducible content) --as-of 2026-12-02 --force-password-change --label "Evaluation week"
 * Account password: set DEMO_ACCOUNT_PASSWORD (min 10 characters) or one is generated and written to backups/ (never printed).
 * Never run by the server, a deployment or `npm start`.
 */
const { start, table } = require('./demo/cli');

(async () => {
  const ctx = await start({ title: 'SOS UMS - demo data seeder', mutates: true });
  const { runSeed, AlreadySeededError, PrerequisiteError } = require('./demo/seeder');
  let code = 0;
  try {
    const report = await runSeed({ options: ctx.args, execute: ctx.execute, target: ctx.target, log: console.log });
    console.log('\nDocuments per collection:');
    console.log(table(report.counts));
    console.log(`\nTotal documents    : ${report.total}`);
    console.log(`Demo accounts      : ${report.accounts} (${report.staffAccounts.length} staff, ${report.studentAccounts} students)`);
    console.log(`Reused baseline    : university=${report.reused.university}, academic years=${report.reused.academicYears}`);
    if (report.notes.length) console.log(`Notes              : ${report.notes.join('; ')}`);
    if (report.problems.length) { console.log('\nValidation problems:'); report.problems.forEach((p) => console.log(`  - ${p}`)); }
    if (report.conflicts.length) { console.log('\nValues that already exist:'); report.conflicts.forEach((c) => console.log(`  - ${c.model}.${c.field}: ${c.existing}`)); }
    if (report.aborted) { console.error(`\n${report.aborted}`); code = 1; }
    else if (!ctx.execute) console.log(`\n${report.note}`);
    else {
      console.log(`\nBatch ${report.batchId} written. Check it with: npm run demo:status`);
      console.log(`Password source    : ${report.passwordSource}`);
      if (report.credentialsFile) console.log(`Credentials file   : ${report.credentialsFile}`);
    }
  } catch (err) {
    console.error(`\n${err instanceof AlreadySeededError || err instanceof PrerequisiteError ? err.message : err.stack}`);
    code = 1;
  }
  await ctx.disconnectDB();
  process.exit(code);
})().catch((e) => { console.error(e.message); process.exit(1); });
