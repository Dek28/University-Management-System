const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const secured = [{ bearerAuth: [] }];
const ok = (description, schema) => ({ description, content: { 'application/json': { schema: schema || ref('Success') } } });
const errs = { 400: { $ref: '#/components/responses/ValidationError' }, 401: { $ref: '#/components/responses/Unauthenticated' }, 403: { $ref: '#/components/responses/Forbidden' } };
const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'string', pattern: '^[a-f0-9]{24}$' } };
const listParams = [
  { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1 } },
  { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100 } },
  { name: 'sort', in: 'query', schema: { type: 'string', example: '-createdAt' } },
  { name: 'q', in: 'query', schema: { type: 'string' } },
];
const body = (schema) => ({ required: true, content: { 'application/json': { schema } } });
const obj = (properties, required = []) => ({ type: 'object', properties, required });
const str = { type: 'string' };

module.exports = {
  openapi: '3.0.3',
  info: { title: 'SOS University Management System API', version: '0.2.0', description: 'Phase 2: authentication, users, roles, permissions, audit logs.' },
  servers: [{ url: '/api/v1' }],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      Success: obj({ success: { type: 'boolean' }, data: {} }),
      Error: obj({ success: { type: 'boolean', example: false }, error: obj({ code: str, message: str, details: { type: 'array', items: obj({ field: str, message: str }) }, requestId: str }) }),
      Login: obj({ username: str, password: str }, ['username', 'password']),
      CreateUser: obj({ username: str, fullName: str, email: str, password: str, role: { type: 'string', example: 'registrar' }, extraPermissions: { type: 'array', items: str }, deniedPermissions: { type: 'array', items: str } }, ['username', 'fullName', 'password', 'role']),
      UpdateUser: obj({ fullName: str, email: str, role: str, status: { type: 'string', enum: ['active', 'locked', 'disabled'] }, extraPermissions: { type: 'array', items: str }, deniedPermissions: { type: 'array', items: str } }),
      CreateRole: obj({ key: str, name: str, description: str, scopeType: { type: 'string', enum: ['global', 'faculty', 'department', 'assigned', 'self'] }, permissions: { type: 'array', items: str } }, ['key', 'name']),
    },
    responses: {
      ValidationError: { description: 'VALIDATION_ERROR', content: { 'application/json': { schema: ref('Error') } } },
      Unauthenticated: { description: 'UNAUTHENTICATED', content: { 'application/json': { schema: ref('Error') } } },
      Forbidden: { description: 'FORBIDDEN (missing permission)', content: { 'application/json': { schema: ref('Error') } } },
    },
  },
  paths: {
    '/health': { get: { tags: ['System'], summary: 'Health check', responses: { 200: ok('OK') } } },
    '/auth/login': { post: { tags: ['Auth'], summary: 'Login; returns access token and sets httpOnly refresh cookie', requestBody: body(ref('Login')), responses: { 200: ok('Logged in'), 401: errs[401], 429: { description: 'RATE_LIMITED' } } } },
    '/auth/refresh': { post: { tags: ['Auth'], summary: 'Rotate refresh token (cookie) and get a new access token', responses: { 200: ok('Refreshed'), 401: errs[401] } } },
    '/auth/logout': { post: { tags: ['Auth'], summary: 'Revoke refresh token', responses: { 200: ok('Logged out') } } },
    '/auth/me': { get: { tags: ['Auth'], summary: 'Current user with effective permissions', security: secured, responses: { 200: ok('Profile'), 401: errs[401] } } },
    '/auth/change-password': { post: { tags: ['Auth'], summary: 'Change own password (revokes all sessions)', security: secured, requestBody: body(obj({ currentPassword: str, newPassword: str }, ['currentPassword', 'newPassword'])), responses: { 200: ok('Changed'), 400: errs[400], 401: errs[401] } } },
    '/users': {
      get: { tags: ['Users'], summary: 'List users — auth.user.view', security: secured, parameters: [...listParams, { name: 'status', in: 'query', schema: str }, { name: 'role', in: 'query', schema: str }], responses: { 200: ok('Users'), 403: errs[403] } },
      post: { tags: ['Users'], summary: 'Create user — auth.user.manage', security: secured, requestBody: body(ref('CreateUser')), responses: { 201: ok('Created'), 400: errs[400], 403: errs[403], 409: { description: 'DUPLICATE' } } },
    },
    '/users/{id}': {
      get: { tags: ['Users'], summary: 'Get user — auth.user.view', security: secured, parameters: [idParam], responses: { 200: ok('User'), 404: { description: 'NOT_FOUND' } } },
      patch: { tags: ['Users'], summary: 'Update user/role/status — auth.user.manage (audited)', security: secured, parameters: [idParam], requestBody: body(ref('UpdateUser')), responses: { 200: ok('Updated'), 422: { description: 'BUSINESS_RULE_VIOLATION (last super admin / self-change)' } } },
    },
    '/users/{id}/reset-password': { post: { tags: ['Users'], summary: 'Admin password reset — auth.user.manage', security: secured, parameters: [idParam], requestBody: body(obj({ newPassword: str }, ['newPassword'])), responses: { 200: ok('Reset') } } },
    '/users/{id}/lock': { post: { tags: ['Users'], summary: 'Lock user — auth.user.manage', security: secured, parameters: [idParam], responses: { 200: ok('Locked') } } },
    '/users/{id}/unlock': { post: { tags: ['Users'], summary: 'Unlock user — auth.user.manage', security: secured, parameters: [idParam], responses: { 200: ok('Unlocked') } } },
    '/roles': {
      get: { tags: ['Roles'], summary: 'List roles — auth.role.view', security: secured, responses: { 200: ok('Roles') } },
      post: { tags: ['Roles'], summary: 'Create custom role — auth.role.manage', security: secured, requestBody: body(ref('CreateRole')), responses: { 201: ok('Created'), 409: { description: 'DUPLICATE' } } },
    },
    '/roles/{id}': {
      get: { tags: ['Roles'], summary: 'Get role — auth.role.view', security: secured, parameters: [idParam], responses: { 200: ok('Role') } },
      patch: { tags: ['Roles'], summary: 'Update role details — auth.role.manage', security: secured, parameters: [idParam], responses: { 200: ok('Updated') } },
      delete: { tags: ['Roles'], summary: 'Delete custom role (not system, not in use) — auth.role.manage', security: secured, parameters: [idParam], responses: { 204: { description: 'Deleted' }, 409: { description: 'ROLE_IN_USE' } } },
    },
    '/roles/{id}/permissions': { put: { tags: ['Roles'], summary: 'Replace role permission set — auth.role.manage (audited)', security: secured, parameters: [idParam], requestBody: body(obj({ permissions: { type: 'array', items: str } }, ['permissions'])), responses: { 200: ok('Updated') } } },
    '/permissions': { get: { tags: ['Roles'], summary: 'Permission catalogue — auth.role.view', security: secured, responses: { 200: ok('Permissions') } } },
    '/audit-logs': { get: { tags: ['Audit'], summary: 'Search audit logs (append-only) — audit.log.view', security: secured, parameters: [...listParams, { name: 'action', in: 'query', schema: str }, { name: 'entityType', in: 'query', schema: str }, { name: 'entityId', in: 'query', schema: str }, { name: 'actor', in: 'query', schema: str }, { name: 'outcome', in: 'query', schema: str }, { name: 'from', in: 'query', schema: { type: 'string', format: 'date-time' } }, { name: 'to', in: 'query', schema: { type: 'string', format: 'date-time' } }], responses: { 200: ok('Audit entries'), 403: errs[403] } } },
  },
};
