/** Shared command-line plumbing for the demo scripts. Credentials are never printed. */
const { bootstrap } = require('./bootstrap');
const { describeTarget, checkExecution } = require('./safety');

/** Loads the environment (before config/env is required), connects, prints the target and applies the execution guards. */
async function start({ title, mutates, needsExecuteFlag = true }) {
  process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'warn';
  const { args, envFile } = bootstrap();
  const env = require('../../config/env');
  const mongoose = require('mongoose');
  const { connectDB, disconnectDB } = require('../../config/db');
  await connectDB();
  const target = describeTarget(env.MONGODB_URI, mongoose.connection.name);
  const execute = !!args.execute;
  const line = '-'.repeat(64);
  console.log(`${line}\n${title}\n${line}`);
  console.log(`Environment file : ${envFile}`);
  console.log(`Target           : ${target.environment}`);
  console.log(`Database         : ${target.dbName}`);
  console.log(`Connection       : ${target.display}`);
  console.log(`Mode             : ${mutates ? (execute ? 'EXECUTE (changes the database)' : 'DRY-RUN (nothing is written)') : 'READ-ONLY'}`);
  console.log(line);
  if (mutates) {
    const problems = checkExecution(target, { execute, expectDb: args.expectDb, confirmProduction: args.confirmProduction, backupPath: args.backupPath, backupMaxAgeHours: args.backupMaxAgeHours });
    if (problems.length) {
      console.error('Refusing to run:');
      problems.forEach((p) => console.error(`  - ${p}`));
      await disconnectDB();
      process.exit(2);
    }
  }
  void needsExecuteFlag;
  return { args, env, target, execute, disconnectDB };
}

const table = (obj, indent = '  ') => Object.entries(obj).map(([k, v]) => `${indent}${k.padEnd(24)} ${v}`).join('\n');

module.exports = { start, table };
