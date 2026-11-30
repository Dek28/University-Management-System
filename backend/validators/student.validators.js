const { z, objectId, idParams, listQuery } = require('./common');

const phone = z.string().trim().transform((v) => v.replace(/[\s()-]/g, '')).pipe(z.string().regex(/^\+?\d{7,15}$/, 'Phone must be 7-15 digits (optional leading +)'));
const optionalPhone = z.union([z.literal(''), phone]).optional().transform((v) => v || undefined);
const text = (max = 150) => z.string().trim().max(max);
const optionalText = (max = 150) => z.union([z.literal(''), text(max)]).optional().transform((v) => v || undefined);

const guardian = z.object({
  name: optionalText(120), relationship: optionalText(40), phones: z.array(phone).max(3).optional().default([]), isPrimary: z.boolean().optional(),
}).strict();

const base = {
  fullName: text().min(3), motherName: text().min(3), sex: z.enum(['Male', 'Female']),
  dateOfBirth: z.union([z.literal(''), z.coerce.date()]).optional().transform((v) => v || undefined),
  nationality: text(60).min(2),
  address: z.object({ district: text(60).min(2), street: optionalText(200) }).strict(),
  phone: optionalPhone, email: z.union([z.literal(''), z.string().email().max(120)]).optional().transform((v) => v || undefined),
  guardians: z.array(guardian).max(3).optional(),
  emergencyContact: z.object({ name: optionalText(120), phone: optionalPhone }).strict().optional(),
  admission: z.object({
    sourceOfInformation: optionalText(60), verifiedBy: objectId.optional(), verifiedByText: optionalText(80),
    enrollmentDate: z.coerce.date(),
    certificate: z.object({ type: optionalText(60), schoolRollNumber: optionalText(40) }).strict().optional(),
    previousInstitution: optionalText(150),
  }).strict(),
  faculty: objectId, department: objectId, program: objectId, degree: objectId, academicYear: objectId, semester: objectId,
  classYear: text(40).min(2), modeOfStudy: text(40).min(2), languageOfInstruction: text(40).min(2),
};

const create = {
  body: z.object({
    ...base,
    studentId: z.string().regex(/^STU\d{7,9}$/, 'Format: STU + year + sequence, e.g. STU20260001').optional(),
    status: z.enum(['Applicant', 'Admitted', 'Active']).default('Applicant'),
    overrideReason: z.string().trim().min(5).max(300).optional(),
  }).strict(),
};

// Status, student ID and placement history are never editable through the generic update.
const update = {
  params: idParams,
  body: z.object(Object.fromEntries(Object.entries(base).map(([k, v]) => [k, v.optional()])))
    .extend({ version: z.number().int().min(0).optional() }).strict(),
};

const list = {
  query: listQuery.extend({
    faculty: objectId.optional(), department: objectId.optional(), program: objectId.optional(), academicYear: objectId.optional(),
    status: z.enum(['Applicant', 'Admitted', 'Active', 'Suspended', 'Graduated', 'Transferred', 'DroppedOut']).optional(),
    sex: z.enum(['Male', 'Female']).optional(), classYear: z.string().max(40).optional(),
    format: z.enum(['json', 'xlsx']).optional(),
  }),
};

const checkDuplicate = {
  body: z.object({ fullName: text().min(3), motherName: text().min(3), dateOfBirth: z.coerce.date().optional(), email: z.string().email().optional(), phone: optionalPhone, studentId: z.string().max(20).optional() }).strict(),
};

const admit = { params: idParams, body: z.object({ reason: z.string().trim().min(3).max(300) }).strict() };

const account = { params: idParams, body: z.object({ password: require('./common').password }).strict() };

const documentUpload = { params: idParams, body: z.object({ type: z.enum(['certificate', 'id', 'transfer_letter', 'medical', 'other']).default('other'), description: z.string().max(300).optional(), confidential: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }).strict() };

module.exports = { create, update, list, checkDuplicate, admit, account, documentUpload };
