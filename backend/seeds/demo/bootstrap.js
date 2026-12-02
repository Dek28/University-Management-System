/**
 * Must run BEFORE config/env is required. Chooses which dotenv file is used:
 *   (default)           backend/.env            (config/env.js loads it by itself)
 *   --env production    backend/.env.production (loaded first; dotenv never overrides, so it takes precedence over .env)
 *   --env-file <path>   any other dotenv file
 * Real shell environment variables always win over files. No environment file is ever modified.
 */
const path = require('path');
const dotenv = require('dotenv');
const { parseArgs } = require('./args');

function bootstrap(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const root = path.join(__dirname, '..', '..');
  let file = null;
  if (args.envFile) file = path.resolve(String(args.envFile));
  else if (args.env === 'production') file = path.join(root, '.env.production');
  else if (args.env && args.env !== 'local') throw new Error('--env accepts "production" or "local"');
  if (file) {
    const res = dotenv.config({ path: file, quiet: true });
    if (res.error) throw new Error(`Cannot read the environment file ${path.basename(file)}: ${res.error.code || res.error.message}`);
  }
  return { args, envFile: file ? path.basename(file) : '.env (default)' };
}

module.exports = { bootstrap };
