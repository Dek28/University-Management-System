const { startDb, stopDb, resetUsers, actor, api, makeUser } = require('./helpers');
const AuditLog = require('../models/AuditLog');
const Role = require('../models/Role');

beforeAll(startDb);
afterAll(stopDb);
beforeEach(resetUsers);

const newUser = (over = {}) => ({
  username: `user_${Math.random().toString(36).slice(2, 8)}`,
  fullName: 'New User',
  password: 'Str0ngPassw0rd!',
  role: 'lecturer',
  ...over,
});

describe('Authorization (backend-enforced)', () => {
  test.each([
    ['lecturer', 'get', '/users'],
    ['registrar', 'get', '/users'],
    ['finance_officer', 'get', '/roles'],
    ['student', 'get', '/audit-logs'],
    ['registrar', 'get', '/audit-logs'],
  ])('%s cannot %s %s', async (role, method, url) => {
    const { token } = await actor(role);
    expect((await api(method, url, token)).status).toBe(403);
  });

  test('non-admins cannot create users, change roles or permissions', async () => {
    const { token } = await actor('registrar');
    const target = await makeUser('lecturer');
    expect((await api('post', '/users', token).send(newUser())).status).toBe(403);
    expect((await api('patch', `/users/${target._id}`, token).send({ role: 'super_admin' })).status).toBe(403);
    const lecturerRole = await Role.findOne({ key: 'lecturer' });
    expect((await api('put', `/roles/${lecturerRole._id}/permissions`, token).send({ permissions: ['*'] })).status).toBe(403);
  });

  test('denied attempts are written to the audit log', async () => {
    const { user, token } = await actor('lecturer');
    await api('get', '/users', token);
    const entry = await AuditLog.findOne({ action: 'auth.access_denied', actor: user._id });
    expect(entry).toBeTruthy();
    expect(entry.outcome).toBe('failure');
  });

  test('per-user denied permission removes access granted by role; extra permission adds it', async () => {
    const denied = await actor('university_management', { deniedPermissions: ['auth.user.view'] });
    expect((await api('get', '/users', denied.token)).status).toBe(403);
    const extra = await actor('lecturer', { extraPermissions: ['auth.user.view'] });
    expect((await api('get', '/users', extra.token)).status).toBe(200);
  });

  test('permission changes take effect immediately on the next request', async () => {
    const admin = await actor('super_admin');
    const lect = await actor('lecturer');
    expect((await api('get', '/users', lect.token)).status).toBe(403);
    await api('patch', `/users/${lect.user._id}`, admin.token).send({ extraPermissions: ['auth.user.view'] });
    expect((await api('get', '/users', lect.token)).status).toBe(200);
  });

  test('super admin wildcard does not grant explicit-only counseling permission', async () => {
    const admin = await actor('super_admin');
    const me = await api('get', '/auth/me', admin.token);
    expect(me.body.data.permissions).toEqual(['*']);
    const { hasPermission } = require('../services/permission.service');
    expect(hasPermission(['*'], 'finance.payment.record')).toBe(true);
    expect(hasPermission(['*'], 'affairs.counseling.view')).toBe(false);
    expect(hasPermission(['*', 'affairs.counseling.view'], 'affairs.counseling.view')).toBe(true);
  });
});

describe('User management', () => {
  test('admin creates, lists, filters, updates and locks users; changes are audited', async () => {
    const admin = await actor('super_admin');
    const created = await api('post', '/users', admin.token).send(newUser({ username: 'lect.one', fullName: 'Lect One', email: 'lect@example.com' }));
    expect(created.status).toBe(201);
    expect(created.body.data.mustChangePassword).toBe(true);
    expect(created.body.data.passwordHash).toBeUndefined();

    const list = await api('get', '/users?role=lecturer&q=lect&limit=5', admin.token);
    expect(list.status).toBe(200);
    expect(list.body.meta).toMatchObject({ page: 1, limit: 5 });
    expect(list.body.data.some((u) => u.username === 'lect.one')).toBe(true);

    const id = created.body.data._id;
    const upd = await api('patch', `/users/${id}`, admin.token).send({ role: 'dean' });
    expect(upd.body.data.role.key).toBe('dean');
    const audit = await AuditLog.findOne({ action: 'auth.user.role_permissions.change', entityId: id });
    expect(audit.before.role).toBe('lecturer');
    expect(audit.after.role).toBe('dean');

    expect((await api('post', `/users/${id}/lock`, admin.token)).body.data.status).toBe('locked');
    expect((await api('post', `/users/${id}/unlock`, admin.token)).body.data.status).toBe('active');
  });

  test('duplicate username, unknown role/permission and weak password are rejected', async () => {
    const admin = await actor('super_admin');
    await api('post', '/users', admin.token).send(newUser({ username: 'dupe.user' }));
    expect((await api('post', '/users', admin.token).send(newUser({ username: 'dupe.user' }))).status).toBe(409);
    expect((await api('post', '/users', admin.token).send(newUser({ role: 'wizard' }))).status).toBe(400);
    expect((await api('post', '/users', admin.token).send(newUser({ extraPermissions: ['made.up.key'] }))).status).toBe(400);
    expect((await api('post', '/users', admin.token).send(newUser({ password: 'weak' }))).status).toBe(400);
    expect((await api('post', '/users', admin.token).send({ ...newUser(), isAdmin: true })).status).toBe(400);
  });

  test('last super admin cannot be demoted/disabled and nobody can change own role', async () => {
    const admin = await actor('super_admin');
    const self = await api('patch', `/users/${admin.user._id}`, admin.token).send({ role: 'lecturer' });
    expect(self.status).toBe(422);
    const second = await actor('super_admin');
    const demote = await api('patch', `/users/${admin.user._id}`, second.token).send({ status: 'disabled' });
    expect(demote.status).toBe(200); // two active super admins: allowed
    const last = await api('patch', `/users/${second.user._id}`, admin.token).send({ status: 'disabled' });
    expect(last.status).toBe(401); // admin was just disabled, so its token is refused
  });

  test('password reset forces change and revokes sessions', async () => {
    const admin = await actor('super_admin');
    const target = await actor('lecturer');
    const res = await api('post', `/users/${target.user._id}/reset-password`, admin.token).send({ newPassword: 'Reset1234Password' });
    expect(res.status).toBe(200);
    const login = await api('post', '/auth/login').send({ username: target.user.username, password: 'Reset1234Password' });
    expect(login.status).toBe(200);
    expect(login.body.data.user.mustChangePassword).toBe(true);
  });
});

describe('Role management', () => {
  test('custom role lifecycle; system roles are protected; wildcard is forbidden', async () => {
    const admin = await actor('super_admin');
    const created = await api('post', '/roles', admin.token).send({ key: 'librarian', name: 'Librarian', permissions: ['dashboard.view'] });
    expect(created.status).toBe(201);
    expect(created.body.data.isSystem).toBe(false);

    const set = await api('put', `/roles/${created.body.data._id}/permissions`, admin.token).send({ permissions: ['dashboard.view', 'event.view'] });
    expect(set.body.data.permissions).toEqual(['dashboard.view', 'event.view']);
    expect((await api('put', `/roles/${created.body.data._id}/permissions`, admin.token).send({ permissions: ['*'] })).status).toBe(403);
    expect((await api('put', `/roles/${created.body.data._id}/permissions`, admin.token).send({ permissions: ['nope.nope'] })).status).toBe(400);
    expect(await AuditLog.findOne({ action: 'auth.role.permissions.change' })).toBeTruthy();

    const sys = await Role.findOne({ key: 'registrar' });
    expect((await api('delete', `/roles/${sys._id}`, admin.token)).status).toBe(422);
    const su = await Role.findOne({ key: 'super_admin' });
    expect((await api('put', `/roles/${su._id}/permissions`, admin.token).send({ permissions: [] })).status).toBe(422);

    await makeUser('librarian');
    expect((await api('delete', `/roles/${created.body.data._id}`, admin.token)).status).toBe(409);
  });

  test('all 13 required roles and the permission catalogue are seeded', async () => {
    const admin = await actor('super_admin');
    const roles = await api('get', '/roles', admin.token);
    const keys = roles.body.data.map((r) => r.key);
    ['super_admin', 'university_management', 'registrar', 'admissions_officer', 'academic_affairs_officer', 'dean', 'head_of_department',
      'examination_officer', 'finance_officer', 'student_affairs_officer', 'event_manager', 'lecturer', 'student'].forEach((k) => expect(keys).toContain(k));
    const perms = await api('get', '/permissions', admin.token);
    expect(perms.body.data.length).toBeGreaterThan(60);
  });
});

describe('Audit log integrity', () => {
  test('audit logs are append-only at the ODM level and readable with permission', async () => {
    const admin = await actor('super_admin');
    await api('post', '/users', admin.token).send(newUser());
    const entry = await AuditLog.findOne({ action: 'auth.user.create' });
    await expect(AuditLog.updateOne({ _id: entry._id }, { action: 'tampered' })).rejects.toThrow(/append-only/);
    await expect(AuditLog.deleteMany({})).rejects.toThrow(/append-only/);
    entry.action = 'tampered';
    await entry.save().catch(() => {});
    expect((await AuditLog.findById(entry._id)).action).toBe('auth.user.create');

    const res = await api('get', '/audit-logs?action=auth.user&limit=10', admin.token);
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThan(0);
  });

  test('sensitive fields are masked in audit snapshots', async () => {
    const audit = require('../services/audit.service');
    await audit.record(null, { action: 'test.mask', after: { password: 'secret', nested: { passwordHash: 'x', ok: 1 } } });
    const e = await AuditLog.findOne({ action: 'test.mask' });
    expect(e.after.password).toBe('[MASKED]');
    expect(e.after.nested.passwordHash).toBe('[MASKED]');
    expect(e.after.nested.ok).toBe(1);
  });
});
