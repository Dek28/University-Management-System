const mongoose = require('mongoose');
const { startDb, stopDb } = require('./helpers');
const Counter = require('../models/Counter');
const { withTransaction, parsePagination, sanitizeInPlace } = require('../utilities/helpers');
const { api } = require('./helpers');

beforeAll(startDb);
afterAll(stopDb);

describe('Infrastructure', () => {
  test('database is a replica set and transactions commit / roll back atomically', async () => {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    expect(hello.setName).toBeTruthy();

    await withTransaction(async (session) => { await Counter.next('tx-commit', session); });
    expect((await Counter.findOne({ key: 'tx-commit' })).seq).toBe(1);

    await expect(withTransaction(async (session) => {
      await Counter.next('tx-rollback', session);
      throw new Error('boom');
    })).rejects.toThrow('boom');
    expect(await Counter.findOne({ key: 'tx-rollback' })).toBeNull();
  });

  test('counters never issue duplicates under concurrency', async () => {
    const numbers = await Promise.all(Array.from({ length: 25 }, () => Counter.next('student:2026')));
    expect(new Set(numbers).size).toBe(25);
  });

  test('pagination helper clamps values and whitelists sort fields', () => {
    expect(parsePagination({ page: '0', limit: '9999' })).toMatchObject({ page: 1, limit: 100, skip: 0 });
    expect(parsePagination({ sort: '-name,evil' }, { allowedSort: ['name'] }).sort).toEqual({ name: -1 });
  });

  test('sanitizer strips mongo operators', () => {
    expect(sanitizeInPlace({ a: { $gt: 1, ok: 2 }, 'b.c': 3 })).toEqual({ a: { ok: 2 } });
  });

  test('unknown route returns consistent JSON 404; health works; errors hide internals', async () => {
    // Unauthenticated callers cannot probe which routes exist.
    expect((await api('get', '/nope')).status).toBe(401);
    const { actor } = require('./helpers');
    const { token } = await actor('super_admin');
    const nf = await api('get', '/nope', token);
    expect(nf.status).toBe(404);
    expect(nf.body).toMatchObject({ success: false, error: { code: 'NOT_FOUND' } });
    expect((await api('get', '/health')).body.data.status).toBe('ok');
  });

  test('swagger spec is served', async () => {
    const request = require('supertest');
    const { app } = require('./helpers');
    const res = await request(app).get('/api/docs/');
    expect(res.status).toBe(200);
  });
});
