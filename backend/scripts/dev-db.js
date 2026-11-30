/**
 * Starts a LOCAL single-node MongoDB replica set for development on port 27018
 * (does not touch any MongoDB Windows service already running on 27017).
 * Data lives in <repo>/.data/mongo (git-ignored).  Usage: npm run db:start
 */
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const PORT = 27018;
const dbPath = path.resolve(__dirname, '..', '..', '.data', 'mongo');
const logPath = path.resolve(__dirname, '..', '..', '.data', 'mongod.log');
const mongod = process.env.MONGOD_PATH || 'mongod';
const mongosh = process.env.MONGOSH_PATH || 'mongosh';

fs.mkdirSync(dbPath, { recursive: true });

const ping = () =>
  spawnSync(mongosh, ['--port', String(PORT), '--quiet', '--eval', 'db.hello().ok'], { encoding: 'utf8' });

if (ping().stdout?.trim() === '1') {
  console.log(`MongoDB already running on ${PORT}`);
} else {
  const child = spawn(mongod, ['--replSet', 'rs0', '--port', String(PORT), '--bind_ip', '127.0.0.1', '--dbpath', dbPath, '--logpath', logPath],
    { detached: true, stdio: 'ignore' });
  child.unref();
  console.log(`Starting mongod on ${PORT} ...`);
}

let tries = 0;
const wait = setInterval(() => {
  const r = ping();
  if (r.stdout?.trim() === '1') {
    clearInterval(wait);
    const init = spawnSync(mongosh, ['--port', String(PORT), '--quiet', '--eval',
      'try{rs.status().ok}catch(e){rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:' + PORT + '"}]}).ok}'], { encoding: 'utf8' });
    console.log('Replica set ready:', init.stdout.trim());
    console.log(`MONGODB_URI=mongodb://127.0.0.1:${PORT}/sos_ums?replicaSet=rs0`);
  } else if (++tries > 30) {
    clearInterval(wait);
    console.error('mongod did not start. Check .data/mongod.log. Set MONGOD_PATH / MONGOSH_PATH if not on PATH.');
    process.exit(1);
  }
}, 1000);
