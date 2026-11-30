const { z, objectId, idParams, listQuery } = require('./common');

const optStr = (max) => z.union([z.literal(''), z.string().trim().max(max)]).optional().transform((v) => v || undefined);
const phone = z.union([z.literal(''), z.string().trim().transform((v) => v.replace(/[\s()-]/g, '')).pipe(z.string().regex(/^\+?\d{7,15}$/, 'Invalid phone'))]).optional().transform((v) => v || undefined);

const staffBody = z.object({
  type: z.enum(['lecturer', 'administrative', 'technical']), fullName: z.string().trim().min(3).max(150), sex: z.enum(['Male', 'Female']),
  dateOfBirth: z.union([z.literal(''), z.coerce.date()]).optional().transform((v) => v || undefined),
  contact: z.object({ phone, email: z.union([z.literal(''), z.string().email().max(120)]).optional().transform((v) => v || undefined), address: optStr(200) }).strict().optional(),
  qualifications: z.array(z.object({ degree: z.string().max(80), field: optStr(80), institution: optStr(120), year: z.number().int().min(1950).max(2100).optional() }).strict()).max(10).optional(),
  employment: z.object({
    hireDate: z.coerce.date().optional(), contractType: z.enum(['full_time', 'part_time', 'contract', 'visiting']).optional(), position: optStr(80),
    status: z.enum(['active', 'on_leave', 'terminated']).optional(), faculty: objectId.optional(), department: objectId.optional(),
  }).strict().optional(),
  lecturer: z.object({ rank: optStr(60), specialization: optStr(120), maxWeeklyHours: z.number().min(1).max(60).optional() }).strict().optional(),
}).strict();

const staff = {
  create: { body: staffBody },
  update: { params: idParams, body: staffBody.partial() },
  list: { query: listQuery.extend({ type: z.enum(['lecturer', 'administrative', 'technical']).optional(), department: objectId.optional(), faculty: objectId.optional(), status: z.enum(['active', 'on_leave', 'terminated']).optional() }) },
  workload: { params: idParams, query: z.object({ semester: objectId.optional() }) },
  account: { params: idParams, body: z.object({ username: z.string().regex(/^[a-z0-9._-]{3,40}$/i), password: require('./common').password, role: z.string().min(2).max(50) }).strict() },
};

const offering = {
  create: { body: z.object({ course: objectId, semester: objectId, section: z.string().trim().min(1).max(10).optional(), lecturers: z.array(objectId).max(5).optional(), classGroup: objectId.optional(), capacity: z.number().int().min(1).max(1000).optional() }).strict() },
  update: { params: idParams, body: z.object({ lecturers: z.array(objectId).max(5).optional(), classGroup: objectId.nullable().optional(), capacity: z.number().int().min(1).max(1000).optional() }).strict() },
  list: { query: listQuery.extend({ semester: objectId.optional(), course: objectId.optional(), lecturer: objectId.optional() }) },
};

const enrollment = {
  create: { body: z.object({ student: objectId, offering: objectId }).strict() },
  bulk: { body: z.object({ student: objectId, offerings: z.array(objectId).min(1).max(12) }).strict() },
  list: { query: listQuery.extend({ student: objectId.optional(), offering: objectId.optional(), semester: objectId.optional(), status: z.enum(['registered', 'dropped', 'completed', 'withdrawn']).optional() }) },
};

const schoolClass = {
  create: { body: z.object({ name: z.string().trim().min(2).max(80), program: objectId, classYear: z.string().min(2).max(40), academicYear: objectId, advisor: objectId.optional() }).strict() },
  list: { query: listQuery.extend({ program: objectId.optional(), academicYear: objectId.optional(), classYear: z.string().max(40).optional() }) },
  students: { params: idParams, body: z.object({ add: z.array(objectId).max(500).optional(), remove: z.array(objectId).max(500).optional() }).strict() },
};

const slot = {
  create: { body: z.object({ offering: objectId, day: z.number().int().min(0).max(6), startMin: z.number().int().min(0).max(1439), endMin: z.number().int().min(1).max(1440), room: objectId }).strict() },
  update: { params: idParams, body: z.object({ day: z.number().int().min(0).max(6).optional(), startMin: z.number().int().min(0).max(1439).optional(), endMin: z.number().int().min(1).max(1440).optional(), room: objectId.optional() }).strict() },
  list: { query: z.object({ semester: objectId.optional(), room: objectId.optional(), lecturer: objectId.optional(), classGroup: objectId.optional(), student: objectId.optional() }) },
};

const attendance = {
  session: { body: z.object({ offering: objectId, date: z.coerce.date(), slotLabel: z.string().max(30).optional(), topic: z.string().max(200).optional() }).strict() },
  records: { params: idParams, body: z.object({ records: z.array(z.object({ student: objectId, status: z.enum(['Present', 'Absent', 'Late', 'Excused']), note: z.string().max(200).optional() }).strict()).min(1).max(500) }).strict() },
  sessions: { query: listQuery.extend({ offering: objectId.optional(), from: z.coerce.date().optional(), to: z.coerce.date().optional() }) },
  summary: { query: z.object({ offering: objectId.optional(), student: objectId.optional() }) },
};

const lookup = {
  list: { query: z.object({ type: z.string().max(40).optional(), all: z.enum(['true', 'false']).optional() }) },
  create: { body: z.object({ type: z.string().regex(/^[a-zA-Z]{2,40}$/), label: z.string().trim().min(1).max(80) }).strict() },
  update: { params: idParams, body: z.object({ label: z.string().trim().min(1).max(80).optional(), active: z.boolean().optional(), order: z.number().int().optional() }).strict() },
};

const portal = {
  contact: { body: z.object({ phone, email: z.union([z.literal(''), z.string().email().max(120)]).optional().transform((v) => v || undefined), street: optStr(200), district: optStr(60) }).strict() },
};

module.exports = { staff, offering, enrollment, schoolClass, slot, attendance, lookup, portal };
