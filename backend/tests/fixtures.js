const { api, actor, makeUser } = require('./helpers');
const { Faculty, Department, Program, Degree, AcademicYear, Semester, Course, CurriculumItem } = require('../models/academic');
const { Staff, Classroom, CourseOffering } = require('../models/operations');

let seq = 0;
const unique = () => `${Date.now().toString(36)}${(seq += 1)}`;

/** References to the seeded academic baseline. */
async function academic() {
  const faculty = await Faculty.findOne({ code: 'FHS' });
  const department = await Department.findOne({ code: 'NUR' });
  const program = await Program.findOne({ code: 'BSC-NUR' });
  const degree = await Degree.findById(program.degree);
  const year = await AcademicYear.findOne({ label: '2026-2027' });
  const semester = await Semester.findOne({ academicYear: year._id, number: 1 });
  return { faculty, department, program, degree, year, semester };
}

async function studentPayload(over = {}) {
  const a = await academic();
  const n = unique();
  return {
    fullName: `Test Student ${n}`, motherName: `Test Mother ${n}`, sex: 'Female', dateOfBirth: '2005-03-14', nationality: 'Somali',
    address: { district: 'Huriwa', street: 'Test street' }, phone: `61${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`,
    email: `s${n}@example.com`, guardians: [{ relationship: 'Father', phones: ['0615000000'], isPrimary: true }],
    emergencyContact: { name: 'Emergency Person', phone: '0616000000' },
    admission: { sourceOfInformation: 'Facebook', enrollmentDate: '2026-09-05', certificate: { type: 'Secondary Certificate', schoolRollNumber: '12345' } },
    faculty: String(a.faculty._id), department: String(a.department._id), program: String(a.program._id), degree: String(a.degree._id),
    academicYear: String(a.year._id), semester: String(a.semester._id), classYear: 'Foundation Year', modeOfStudy: 'Full time', languageOfInstruction: 'English',
    status: 'Applicant', ...over,
  };
}

const createStudent = async (token, over) => {
  const res = await api('post', '/students', token).send(await studentPayload(over));
  if (res.status !== 201) throw new Error(`createStudent failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
};

/** Student that is Active (Applicant -> Admitted -> Active through the real endpoints). */
async function activeStudent(adminToken, over) {
  const s = await createStudent(adminToken, over);
  await api('post', `/students/${s._id}/admit`, adminToken).send({ reason: 'Admission approved' });
  const res = await api('post', `/students/${s._id}/activate`, adminToken).send({ reason: 'Registration completed' });
  return res.body.data;
}

async function makeCourse(adminToken, over = {}) {
  const a = await academic();
  const n = unique();
  const res = await api('post', '/academic/courses', adminToken).send({ code: `C${n}`.toUpperCase(), title: `Course ${n}`, department: String(a.department._id), creditHours: 3, ...over });
  if (res.status !== 201) throw new Error(`makeCourse failed: ${JSON.stringify(res.body)}`);
  return res.body.data;
}

async function makeLecturer(over = {}) {
  const a = await academic();
  const n = unique();
  return Staff.create({ employeeId: `EMP9${n}`.slice(0, 12), type: 'lecturer', fullName: `Lecturer ${n}`, sex: 'Male', employment: { status: 'active', faculty: a.faculty._id, department: a.department._id }, ...over });
}

async function makeRoom(over = {}) {
  return Classroom.create({ code: `R${unique()}`.toUpperCase(), capacity: 60, ...over });
}

/** Course in the BSc Nursing curriculum, offered this semester, with a lecturer. */
async function offeringFor(adminToken, { lecturer, capacity = 60, course } = {}) {
  const a = await academic();
  const c = course || await makeCourse(adminToken);
  await CurriculumItem.updateOne({ program: a.program._id, course: c._id }, { $setOnInsert: { classYear: 'Foundation Year', semesterNo: 1, category: 'core' } }, { upsert: true });
  const lect = lecturer || await makeLecturer();
  const res = await api('post', '/offerings', adminToken).send({ course: String(c._id), semester: String(a.semester._id), lecturers: [String(lect._id)], capacity });
  if (res.status !== 201) throw new Error(`offering failed: ${JSON.stringify(res.body)}`);
  return { offering: res.body.data, lecturer: lect, course: c };
}

module.exports = { academic, studentPayload, createStudent, activeStudent, makeCourse, makeLecturer, makeRoom, offeringFor, actor, makeUser, api, unique };
