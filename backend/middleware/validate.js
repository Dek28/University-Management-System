const AppError = require('../utilities/AppError');

/**
 * validate({ body, query, params }) with zod schemas. Parsed (and stripped) values replace the originals.
 */
const validate = (schemas) => (req, _res, next) => {
  const details = [];
  for (const part of ['params', 'query', 'body']) {
    if (!schemas[part]) continue;
    const result = schemas[part].safeParse(req[part] ?? {});
    if (!result.success) {
      result.error.issues.forEach((i) => details.push({ field: [part, ...i.path].join('.'), message: i.message }));
    } else if (part === 'query') {
      Object.keys(req.query).forEach((k) => delete req.query[k]);
      Object.assign(req.query, result.data);
    } else {
      req[part] = result.data;
    }
  }
  if (details.length) return next(AppError.badRequest('Validation failed', details));
  next();
};

module.exports = validate;
