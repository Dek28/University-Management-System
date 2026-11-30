const { z, objectId, idParams, password, listQuery } = require('./common');

const scope = z.object({ facultyIds: z.array(objectId).optional(), departmentIds: z.array(objectId).optional() }).strict();
const perms = z.array(z.string().max(80)).max(200);
const status = z.enum(['active', 'locked', 'disabled']);

const list = { query: listQuery.extend({ status: status.optional(), role: z.string().max(50).optional() }) };
const get = { params: idParams };
const create = {
  body: z.object({
    username: z.string().regex(/^[a-z0-9._-]{3,40}$/i, 'Username: 3-40 letters, digits, . _ -'),
    fullName: z.string().trim().min(2).max(120),
    email: z.string().email().max(120).optional(),
    password,
    role: z.string().min(2).max(50),
    extraPermissions: perms.optional(),
    deniedPermissions: perms.optional(),
    scope: scope.optional(),
  }).strict(),
};
const update = {
  params: idParams,
  body: z.object({
    fullName: z.string().trim().min(2).max(120).optional(),
    email: z.string().email().max(120).optional(),
    role: z.string().min(2).max(50).optional(),
    status: status.optional(),
    extraPermissions: perms.optional(),
    deniedPermissions: perms.optional(),
    scope: scope.optional(),
  }).strict(),
};
const resetPassword = { params: idParams, body: z.object({ newPassword: password }).strict() };

module.exports = { list, get, create, update, resetPassword };
