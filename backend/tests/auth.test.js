const request = require('supertest');
const { startDb, stopDb, resetUsers, makeUser, loginAs, api, app, PASSWORD } = require('./helpers');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');

beforeAll(startDb);
afterAll(stopDb);
beforeEach(resetUsers);

describe('Authentication', () => {
  test('login succeeds, returns token + permissions, sets httpOnly refresh cookie, hashes password', async () => {
    const u = await makeUser('registrar');
    const { res } = await loginAs(u);
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.user.role.key).toBe('registrar');
    expect(res.body.data.user.permissions).toContain('student.record.create');
    expect(res.headers['set-cookie'][0]).toMatch(/HttpOnly/i);
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash/);
    const stored = await User.findById(u._id).select('+passwordHash');
    expect(stored.passwordHash).not.toBe(PASSWORD);
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$/);
  });

  test('wrong password and unknown user return the same generic 401', async () => {
    const u = await makeUser('registrar');
    const a = await api('post', '/auth/login').send({ username: u.username, password: 'WrongPassw0rd!' });
    const b = await api('post', '/auth/login').send({ username: 'nobody', password: 'WrongPassw0rd!' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error.message).toBe(b.body.error.message);
  });

  test('account locks after repeated failures even with the right password afterwards', async () => {
    const u = await makeUser('registrar');
    for (let i = 0; i < 3; i += 1) await api('post', '/auth/login').send({ username: u.username, password: 'WrongPassw0rd!' });
    const { res } = await loginAs(u);
    expect(res.status).toBe(401);
    expect(res.body.error.message).toMatch(/locked/i);
  });

  test('disabled users cannot log in', async () => {
    const u = await makeUser('registrar', { status: 'disabled' });
    expect((await loginAs(u)).res.status).toBe(401);
  });

  test('protected routes reject missing and malformed tokens', async () => {
    expect((await api('get', '/auth/me')).status).toBe(401);
    expect((await api('get', '/auth/me', 'garbage')).status).toBe(401);
    expect((await api('get', '/users')).status).toBe(401);
  });

  test('refresh rotates the token; reusing the old one revokes the family', async () => {
    const u = await makeUser('registrar');
    const { cookie } = await loginAs(u);
    const r1 = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
    expect(r1.status).toBe(200);
    const newCookie = r1.headers['set-cookie'];
    const reuse = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);
    expect(reuse.status).toBe(401);
    const afterReuse = await request(app).post('/api/v1/auth/refresh').set('Cookie', newCookie);
    expect(afterReuse.status).toBe(401);
  });

  test('logout revokes the refresh token', async () => {
    const u = await makeUser('registrar');
    const { cookie } = await loginAs(u);
    await request(app).post('/api/v1/auth/logout').set('Cookie', cookie);
    expect((await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie)).status).toBe(401);
  });

  test('first-login users must change password before using the API', async () => {
    const u = await makeUser('super_admin', { mustChangePassword: true });
    const { token } = await loginAs(u);
    const blocked = await api('get', '/users', token);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const weak = await api('post', '/auth/change-password', token).send({ currentPassword: PASSWORD, newPassword: 'short' });
    expect(weak.status).toBe(400);
    const ok = await api('post', '/auth/change-password', token).send({ currentPassword: PASSWORD, newPassword: 'N3wStrongPassword' });
    expect(ok.status).toBe(200);
    const relog = await api('post', '/auth/login').send({ username: u.username, password: 'N3wStrongPassword' });
    expect(relog.status).toBe(200);
    expect((await api('get', '/users', relog.body.data.accessToken)).status).toBe(200);
  });

  test('login attempts are audited (success and failure)', async () => {
    const u = await makeUser('registrar');
    await api('post', '/auth/login').send({ username: u.username, password: 'WrongPassw0rd!' });
    await loginAs(u);
    const entries = await AuditLog.find({ action: 'auth.login', entityId: String(u._id) });
    expect(entries.map((e) => e.outcome).sort()).toEqual(['failure', 'success']);
  });

  test('request validation rejects unknown fields and operator injection', async () => {
    const res = await api('post', '/auth/login').send({ username: { $gt: '' }, password: { $gt: '' } });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
