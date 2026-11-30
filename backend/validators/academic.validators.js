const { z, objectId } = require('./common');

const name = z.string().trim().min(2).max(150);
const code = z.string().trim().min(2).max(30).regex(/^[A-Za-z0-9._-]+$/, 'Letters, digits, . _ - only');
const date = z.coerce.date();
const active = z.boolean();

const schemas = {
  universities: z.object({ code, name, motto: z.string().max(200).optional(), address: z.string().max(300).optional(), active: active.optional() }).strict(),
  faculties: z.object({ university: objectId, code, name, dean: objectId.nullable().optional(), active: active.optional() }).strict(),
  departments: z.object({ faculty: objectId, code, name, head: objectId.nullable().optional(), active: active.optional() }).strict(),
  degrees: z.object({ code, name, level: z.string().max(50).optional(), durationYears: z.number().min(0.5).max(10).optional(), active: active.optional() }).strict(),
  programs: z.object({
    department: objectId, degree: objectId, code, name, durationYears: z.number().min(0.5).max(10), totalCredits: z.number().min(0).optional(),
    semestersPerYear: z.number().int().min(1).max(4).optional(), classYears: z.array(z.string().max(40)).max(10).optional(),
    legacyAliases: z.array(z.string().max(120)).max(10).optional(), active: active.optional(),
  }).strict(),
  courses: z.object({
    code, title: name, department: objectId, creditHours: z.number().min(0.5).max(30), contactHours: z.number().min(0).optional(),
    type: z.enum(['theory', 'practical', 'mixed']).optional(), prerequisites: z.array(objectId).max(10).optional(), active: active.optional(),
  }).strict(),
  'academic-years': z.object({ label: z.string().regex(/^\d{4}-\d{4}$/, 'Format YYYY-YYYY'), startDate: date, endDate: date, isCurrent: active.optional() }).strict(),
  semesters: z.object({ academicYear: objectId, number: z.number().int().min(1).max(4), name, startDate: date, endDate: date, registrationOpen: active.optional() }).strict(),
  classrooms: z.object({ code, building: z.string().max(100).optional(), capacity: z.number().int().min(1).max(2000), type: z.enum(['lecture', 'lab', 'skills_lab', 'hall', 'other']).optional(), active: active.optional() }).strict(),
};

const curriculumItem = z.object({
  course: objectId, classYear: z.string().min(1).max(40), semesterNo: z.number().int().min(1).max(4), category: z.enum(['core', 'elective']).optional(),
}).strict();

module.exports = { schemas, curriculumItem };
