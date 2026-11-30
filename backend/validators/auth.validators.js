const { z, password } = require('./common');

const login = { body: z.object({ username: z.string().min(1).max(60), password: z.string().min(1).max(128) }).strict() };
const changePassword = {
  body: z.object({ currentPassword: z.string().min(1).max(128), newPassword: password }).strict(),
};

module.exports = { login, changePassword };
