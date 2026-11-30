const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { connectDB, disconnectDB } = require('../config/db');
const seed = require('../seeds/seed');
const app = require('../app');
const User = require('../models/User');
const Role = require('../models/Role');
const { hashPassword } = require('../services/auth.service');

let replSet;
const PASSWORD = 'Str0ngPassw0rd!';

async function startDb() {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await connectDB(replSet.getUri());
  await seed();
}

async function stopDb() {
  await disconnectDB();
  if (replSet) await replSet.stop();
}

async function resetUsers() {
  await mongoose.connection.collection('users').deleteMany({});
  await mongoose.connection.collection('refreshtokens').deleteMany({});
}

async function makeUser(roleKey, overrides = {}) {
  const role = await Role.findOne({ key: roleKey });
  const username = overrides.username || `${roleKey}_${Math.random().toString(36).slice(2, 8)}`;
  return User.create({
    username,
    fullName: `Test ${roleKey}`,
    passwordHash: await hashPassword(PASSWORD),
    role: role._id,
    mustChangePassword: false,
    ...overrides,
  });
}

async function loginAs(user, password = PASSWORD) {
  const res = await request(app).post('/api/v1/auth/login').send({ username: user.username, password });
  return { res, token: res.body?.data?.accessToken, cookie: res.headers['set-cookie'] };
}

/** Creates a user with the given role and returns { user, token }. */
async function actor(roleKey, overrides) {
  const user = await makeUser(roleKey, overrides);
  const { token } = await loginAs(user);
  return { user, token };
}

const api = (method, url, token) => {
  const r = request(app)[method](`/api/v1${url}`);
  return token ? r.set('Authorization', `Bearer ${token}`) : r;
};

module.exports = { startDb, stopDb, resetUsers, makeUser, loginAs, actor, api, app, PASSWORD };
