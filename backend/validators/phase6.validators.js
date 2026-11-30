const { z, objectId, idParams, listQuery } = require('./common');

const date = z.coerce.date();
const text = (min, max) => z.string().trim().min(min).max(max);
const opt = (max) => z.string().trim().max(max).optional();

const decision = { params: idParams, body: z.object({ comment: opt(500) }).strict() };
const rejectBody = { params: idParams, body: z.object({ reason: text(5, 500) }).strict() };
const idOnly = { params: idParams };
const caseList = (extra = {}) => ({ query: listQuery.extend({ student: objectId.optional(), status: z.string().max(20).optional(), ...extra }) });

const suspension = {
  apply: { body: z.object({ student: objectId, reason: z.object({ category: z.enum(['financial', 'health', 'personal', 'family', 'academic', 'employment', 'other']), notes: opt(1000) }).strict(), startDate: date, expectedReturnDate: date }).strict() },
  portalApply: { body: z.object({ reason: z.object({ category: z.enum(['financial', 'health', 'personal', 'family', 'academic', 'employment', 'other']), notes: opt(1000) }).strict(), startDate: date, expectedReturnDate: date }).strict() },
  extend: { params: idParams, body: z.object({ newExpectedReturnDate: date, reason: text(10, 500) }).strict() },
  list: caseList({ overdue: z.enum(['true', 'false']).optional(), kind: z.enum(['suspension', 'extension']).optional() }),
};
const resumption = {
  apply: { body: z.object({ suspension: objectId, requestedDate: date, notes: opt(1000) }).strict() },
  list: caseList(),
};
const dropout = {
  apply: { body: z.object({
    student: objectId, kind: z.enum(['voluntary_withdrawal', 'administrative']), reason: z.object({ category: z.enum(['financial', 'personal', 'academic', 'employment', 'relocation', 'other']), notes: opt(1000) }).strict(),
    lastAcademicYear: objectId.optional(), lastSemester: objectId.optional(), discontinuationDate: date,
  }).strict() },
  list: caseList({ kind: z.enum(['voluntary_withdrawal', 'administrative']).optional() }),
};
const placement = z.object({ faculty: objectId, department: objectId, program: objectId, classYear: opt(40) }).strict();
const transfer = {
  apply: { body: z.object({ student: objectId, type: z.enum(['external', 'internal']), reason: text(10, 1000), effectiveDate: date.optional(), destinationInstitution: opt(150), to: placement.optional() }).strict()
    .superRefine((b, ctx) => {
      if (b.type === 'external' && !b.destinationInstitution) ctx.addIssue({ code: 'custom', path: ['destinationInstitution'], message: 'Destination institution is required' });
      if (b.type === 'internal' && !b.to) ctx.addIssue({ code: 'custom', path: ['to'], message: 'The destination faculty, department and program are required' });
    }) },
  portalApply: { body: z.object({ type: z.enum(['external', 'internal']), reason: text(10, 1000), effectiveDate: date.optional(), destinationInstitution: opt(150), to: placement.optional() }).strict()
    .superRefine((b, ctx) => {
      if (b.type === 'external' && !b.destinationInstitution) ctx.addIssue({ code: 'custom', path: ['destinationInstitution'], message: 'Destination institution is required' });
      if (b.type === 'internal' && !b.to) ctx.addIssue({ code: 'custom', path: ['to'], message: 'The destination faculty, department and program are required' });
    }) },
  waive: { params: idParams, body: z.object({ reason: text(10, 500) }).strict() },
  list: caseList({ type: z.enum(['external', 'internal']).optional() }),
};
const graduation = {
  assess: { body: z.object({ student: objectId }).strict() },
  checklist: { params: idParams, body: z.object({ item: text(2, 80), done: z.boolean() }).strict() },
  candidates: { query: listQuery.extend({ program: objectId.optional() }) },
  list: caseList(),
};
const alumni = {
  list: { query: listQuery.extend({ year: z.coerce.number().int().min(1990).max(2200).optional(), membership: z.enum(['active', 'inactive']).optional() }) },
  update: { params: idParams, body: z.object({ employment: z.object({ employer: opt(120), title: opt(120), since: date.optional() }).strict().optional(), membershipStatus: z.enum(['active', 'inactive']).optional() }).strict() },
  revoke: { params: idParams, body: z.object({ reason: text(10, 300) }).strict() },
};

const affairs = {
  createCase: { body: z.object({ type: z.enum(['complaint', 'suggestion', 'feedback', 'welfare', 'disciplinary', 'conduct', 'counseling']), student: objectId.optional(), subject: text(3, 150), description: opt(3000), confidential: z.boolean().optional(), assignedTo: objectId.optional() }).strict() },
  portalCase: { body: z.object({ type: z.enum(['complaint', 'suggestion', 'feedback', 'welfare']), subject: text(3, 150), description: opt(3000) }).strict() },
  updateCase: { params: idParams, body: z.object({ status: z.enum(['open', 'in_progress', 'resolved', 'closed']).optional(), assignedTo: objectId.optional(), note: opt(1000) }).strict() },
  note: { params: idParams, body: z.object({ note: text(2, 1000), internal: z.boolean().optional() }).strict() },
  counseling: { params: idParams, body: z.object({ text: text(2, 5000) }).strict() },
  list: { query: listQuery.extend({ type: z.string().max(20).optional(), status: z.string().max(20).optional(), student: objectId.optional(), assignedTo: objectId.optional(), mine: z.enum(['true', 'false']).optional() }) },
  disciplinary: { body: z.object({ student: objectId, case: objectId.optional(), offence: text(3, 300), sanction: text(3, 300), startDate: date.optional(), endDate: date.optional(), examBan: z.boolean().optional() }).strict() },
  club: { body: z.object({ name: text(2, 100), description: opt(500), advisor: objectId.optional() }).strict() },
  clubUpdate: { params: idParams, body: z.object({ name: text(2, 100).optional(), description: opt(500), advisor: objectId.optional(), active: z.boolean().optional() }).strict() },
  member: { params: idParams, body: z.object({ student: objectId }).strict() },
  leader: { params: idParams, body: z.object({ student: objectId, role: text(2, 60) }).strict() },
  idcard: { params: idParams, body: z.object({ reason: opt(120) }).strict() },
};

const audience = z.object({ all: z.boolean().optional(), students: z.boolean().optional(), staff: z.boolean().optional(), faculties: z.array(objectId).max(20).optional() }).strict();
const eventBody = z.object({
  title: text(3, 150), type: z.enum(['seminar', 'conference', 'workshop', 'training', 'graduation', 'orientation', 'celebration', 'academic', 'other']), description: opt(3000), venue: opt(150),
  startAt: date, endAt: date, registrationDeadline: date.optional(), capacity: z.number().int().min(1).max(100000).optional(), audience: audience.optional(),
}).strict();
const events = {
  create: { body: eventBody },
  update: { params: idParams, body: eventBody.partial() },
  status: { params: idParams, body: z.object({ status: z.enum(['draft', 'published', 'cancelled', 'completed']), reason: opt(300) }).strict() },
  list: { query: listQuery.extend({ status: z.enum(['draft', 'published', 'cancelled', 'completed']).optional(), type: z.string().max(20).optional(), upcoming: z.enum(['true', 'false']).optional() }) },
  checkin: { params: idParams.extend({ rid: objectId }), body: z.object({ attended: z.boolean().optional() }).strict() },
  announcement: { body: z.object({ title: text(3, 150), body: text(3, 3000), audience: z.object({ students: z.boolean().optional(), staff: z.boolean().optional() }).strict().optional(), publishAt: date.optional(), expiresAt: date.optional() }).strict() },
};

module.exports = { decision, rejectBody, idOnly, suspension, resumption, dropout, transfer, graduation, alumni, affairs, events };
