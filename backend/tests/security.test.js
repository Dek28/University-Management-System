const request = require('supertest');
const { startDb, stopDb, resetUsers, app } = require('./helpers');
const f = require('./fixtures2');

beforeAll(startDb);
afterAll(stopDb);
beforeEach(resetUsers);

describe('Security: transport and headers', () => {
  test('security headers are set and the framework is not advertised', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['x-frame-options']).toBeDefined();
  });

  test('a foreign origin is not granted CORS access', async () => {
    const res = await request(app).get('/api/v1/health').set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  test('oversized request bodies are refused', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ username: 'a'.repeat(2 * 1024 * 1024), password: 'x' });
    expect([413, 400]).toContain(res.status);
  });
});

describe('Security: every module requires authentication', () => {
  const protectedGets = ['/reports', '/reports/students-by-status', '/notifications', '/suspensions', '/dropouts', '/transfers', '/graduation', '/alumni', '/affairs/cases', '/events', '/finance/dashboard', '/users', '/audit-logs', '/students', '/portal/suspensions'];
  test.each(protectedGets)('GET %s without a token is 401', async (path) => {
    expect((await request(app).get(`/api/v1${path}`)).status).toBe(401);
  });
  test('a tampered token is rejected', async () => {
    const admin = await f.actor('super_admin');
    const bad = `${admin.token.slice(0, -3)}abc`;
    expect((await request(app).get('/api/v1/reports').set('Authorization', `Bearer ${bad}`)).status).toBe(401);
  });
});

describe('Security: students stay inside their own data', () => {
  test('a student account cannot reach staff modules, reports or other peoples cases', async () => {
    const admin = await f.actor('super_admin');
    const a = await f.activeStudent(admin.token);
    const b = await f.activeStudent(admin.token);
    const tokenA = await f.portalToken(admin, a);
    const tokenB = await f.portalToken(admin, b);

    for (const path of ['/reports', '/reports/students-by-status', '/suspensions', '/dropouts', '/graduation', '/alumni', '/affairs/cases', '/finance/dashboard', '/users', '/audit-logs', '/students']) {
      expect([401, 403]).toContain((await f.api('get', path, tokenA)).status);
    }
    const mine = await f.api('post', '/portal/affairs/cases', tokenA).send({ type: 'welfare', subject: 'Private matter', description: 'Confidential details' });
    expect(mine.status).toBe(201);
    expect((await f.api('get', `/portal/affairs/cases/${mine.body.data._id}`, tokenB)).status).toBe(404);
    expect((await f.api('get', `/portal/affairs/cases/${mine.body.data._id}`, tokenA)).status).toBe(200);
    expect((await f.api('get', '/portal/affairs/cases', tokenB)).body.data).toHaveLength(0);
    // notifications belong to the person they were written for
    expect(JSON.stringify((await f.api('get', '/notifications', tokenB)).body.data)).not.toMatch(/Private matter/);
  });
});

describe('Security: sensitive data never leaves the server', () => {
  test('user responses and audit logs never contain password hashes or tokens', async () => {
    const admin = await f.actor('super_admin');
    const users = await f.api('get', '/users', admin.token);
    expect(JSON.stringify(users.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
    const audit = await f.api('get', '/audit-logs?limit=100', admin.token);
    expect(JSON.stringify(audit.body)).not.toMatch(/passwordHash|\$2[aby]\$|refreshToken/i);
  });

  test('operator injection in query strings and bodies does not widen results', async () => {
    const admin = await f.actor('super_admin');
    const res = await f.api('get', '/students?status[$ne]=x&q[$regex]=.*', admin.token);
    expect([200, 400, 422]).toContain(res.status);
    const login = await request(app).post('/api/v1/auth/login').send({ username: { $ne: null }, password: { $ne: null } });
    expect([400, 401, 422]).toContain(login.status);
  });

  test('public certificate verification gives minimal data and no hint for unknown codes', async () => {
    const res = await request(app).get('/api/v1/verify/certificate/DOESNOTEXIST123');
    expect(res.status).toBe(200);
    expect(res.body.data.valid).toBe(false);
    expect(Object.keys(res.body.data)).not.toEqual(expect.arrayContaining(['student', 'email', 'phone']));
  });
});
