const { z, idParams } = require('./common');

const perms = z.array(z.string().max(80)).max(200);
const scopeType = z.enum(['global', 'faculty', 'department', 'assigned', 'self']);

const create = {
  body: z.object({
    key: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/, 'Key: lowercase letters, digits, underscore'),
    name: z.string().trim().min(2).max(80),
    description: z.string().max(300).optional(),
    scopeType: scopeType.optional(),
    permissions: perms.optional(),
  }).strict(),
};
const update = {
  params: idParams,
  body: z.object({ name: z.string().trim().min(2).max(80).optional(), description: z.string().max(300).optional(), scopeType: scopeType.optional() }).strict(),
};
const setPermissions = { params: idParams, body: z.object({ permissions: perms }).strict() };

module.exports = { create, update, setPermissions, byId: { params: idParams } };
