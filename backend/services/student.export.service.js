const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const studentService = require('./student.service');
const files = require('./file.service');
const FileAsset = require('../models/FileAsset');

const fmt = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const name = (x) => (x && typeof x === 'object' ? x.name || x.label || x.fullName || '' : x || '');

// Same 32 fields (and order of the Excel form) + status.
const COLUMNS = [
  ['Source of Information', (s) => s.admission?.sourceOfInformation], ['Verified By', (s) => s.admission?.verifiedBy?.fullName || s.admission?.verifiedByText],
  ['Student ID Number', (s) => s.studentId], ['Student Name', (s) => s.fullName], ["Mother's Name", (s) => s.motherName], ['Sex', (s) => s.sex],
  ['Date of Birth', (s) => fmt(s.dateOfBirth)], ['Student Photo', (s) => (s.photo ? 'attached' : '')], ['Nationality', (s) => s.nationality],
  ['District Address', (s) => s.address?.district], ['Street Address', (s) => s.address?.street], ['Student Phone', (s) => s.phone], ['Student Email', (s) => s.email],
  ['Guardian Phone', (s) => (s.guardians?.[0]?.phones || []).join(' / ')], ['Guardian Relationship', (s) => s.guardians?.[0]?.relationship],
  ['Emergency Contact Name', (s) => s.emergencyContact?.name], ['Emergency Contact Phone', (s) => s.emergencyContact?.phone],
  ['Enrollment Date', (s) => fmt(s.admission?.enrollmentDate)], ['Certificate Type', (s) => s.admission?.certificate?.type],
  ['School Roll Number', (s) => s.admission?.certificate?.schoolRollNumber], ['Certificate Attachment', (s) => (s.admission?.certificate?.file ? 'attached' : '')],
  ['University', (s) => name(s.university)], ['Faculty', (s) => name(s.faculty)], ['Department', (s) => name(s.department)], ['Program', (s) => name(s.program)],
  ['Degree', (s) => name(s.degree)], ['Academic Year', (s) => s.academicYear?.label], ['Class Year', (s) => s.classYear], ['Semester', (s) => name(s.semester)],
  ['Mode of Study', (s) => s.modeOfStudy], ['Language of Instruction', (s) => s.languageOfInstruction], ['Student Status', (s) => s.status],
];

async function toExcel(req, query) {
  const { items } = await studentService.list(req, query, { forExport: true });
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SOS UMS';
  const ws = wb.addWorksheet('Students');
  ws.addRow(COLUMNS.map(([h]) => h)).font = { bold: true };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBE8FE' } };
  items.forEach((s) => ws.addRow(COLUMNS.map(([, f]) => f(s) ?? '')));
  ws.columns.forEach((c) => { c.width = 22; });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  return { buffer: await wb.xlsx.writeBuffer(), count: items.length };
}

/** One-page printable student profile (PDF). */
async function profilePdf(req, id) {
  const s = await studentService.get(req, id);
  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((r) => doc.on('end', () => r(Buffer.concat(chunks))));

  doc.rect(0, 0, doc.page.width, 70).fill('#0b1f4b');
  doc.fillColor('#fff').fontSize(18).text('SOS University', 40, 22).fontSize(10).text('Student Profile', 40, 46);
  doc.fillColor('#0f1b3d');

  let y = 90;
  if (s.photo?._id) {
    try {
      const asset = await FileAsset.findById(s.photo._id);
      doc.image(await files.readBuffer(asset), doc.page.width - 150, y, { fit: [110, 130] });
    } catch { /* photo missing from storage: continue without it */ }
  }
  doc.fontSize(16).text(s.fullName, 40, y).fontSize(10).fillColor('#5b6785').text(`${s.studentId}  ·  ${s.status}`).fillColor('#0f1b3d');
  y = 160;
  COLUMNS.forEach(([label, f]) => {
    const v = f(s);
    if (v === undefined || v === '' || label === 'Student Photo' || label === 'Certificate Attachment') return;
    if (y > doc.page.height - 60) { doc.addPage(); y = 50; }
    doc.fontSize(9).fillColor('#5b6785').text(label, 40, y, { width: 170 });
    doc.fontSize(10).fillColor('#0f1b3d').text(String(v), 215, y, { width: 330 });
    y += 17;
  });
  doc.fontSize(8).fillColor('#5b6785').text(`Printed ${new Date().toISOString().slice(0, 10)} by ${req.user.username}`, 40, doc.page.height - 40);
  doc.end();
  return { buffer: await done, studentId: s.studentId };
}

module.exports = { toExcel, profilePdf, COLUMNS };
