const { z } = require('zod');
const v = require('../validators/student.validators');

// Reuse the API create schema so imported rows obey exactly the same rules as the admission form
// (objectIds arrive as ObjectId instances from the mapper, so they are stringified first).
const stringify = (o) => JSON.parse(JSON.stringify(o));
const createSchema = z.any().transform((o) => stringify(o)).pipe(v.create.body);

module.exports = { createSchema };
