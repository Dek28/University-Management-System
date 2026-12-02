const path = require('path');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const FileAsset = require('../models/FileAsset');
const files = require('./file.service');
const clearance = require('./clearance.service');
const finance = require('./finance.service');
const marks = require('./marks.service');
const Student = require('../models/Student');
const Counter = require('../models/Counter');
const { TranscriptIssue } = require('../models/exams');
const audit = require('./audit.service');

const LOGO = path.join(__dirname, '..', 'assets', 'logo.jpeg');
const NAVY = '#0b1f4b'; const BLUE = '#1d5fd1'; const GREY = '#5b6785';
const money = (cents) => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');

function toBuffer(build, options) {
  const doc = new PDFDocument(options);
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((r) => doc.on('end', () => r(Buffer.concat(chunks))));
  return Promise.resolve(build(doc)).then(() => { doc.end(); return done; });
}

async function photoBuffer(student) {
  if (!student?.photo) return null;
  try { return await files.readBuffer(await FileAsset.findById(student.photo)); } catch { return null; }
}

/** Printable examination clearance card (landscape A5): logo, photo, student/exam details, status, reference number and QR. */
async function clearanceCard(id) {
  const c = await clearance.getClearance(id);
  const photo = await photoBuffer(c.student);
  const qr = await QRCode.toBuffer(c.qrUrl, { margin: 1, width: 220 });
  const valid = c.status !== 'Revoked';
  const buffer = await toBuffer((doc) => {
    const W = doc.page.width; const H = doc.page.height;
    doc.rect(8, 8, W - 16, H - 16).lineWidth(2).stroke(NAVY);
    doc.rect(8, 8, W - 16, 78).fill('#eef3fb');
    try { doc.image(LOGO, 24, 16, { fit: [62, 62] }); } catch { /* logo is optional */ }
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(24).text('SOS UNIVERSITY', 100, 24);    doc.rect(8, 92, W - 16, 38).fill(NAVY);
    doc.fillColor('#fff').font('Helvetica-Bold').fontSize(15).text('EXAMINATION CLEARANCE CARD', 8, 98, { width: W - 16, align: 'center' });
    doc.font('Helvetica').fontSize(10).text(`(${(c.exam.assessmentType?.name || 'Examination').toUpperCase()})`, 8, 116, { width: W - 16, align: 'center' });

    if (photo) { try { doc.image(photo, 30, 150, { fit: [95, 115], align: 'center' }); } catch { doc.rect(30, 150, 95, 115).stroke(GREY); } } else doc.rect(30, 150, 95, 115).stroke(GREY);
    const field = (label, value, x, y, w = 175) => { doc.fillColor(GREY).font('Helvetica').fontSize(8).text(label, x, y, { width: w }); doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(11).text(value || '—', x, y + 10, { width: w }); };
    field('Name', c.student.fullName, 145, 148, 190); field('Student ID', c.student.studentId, 345, 148);
    field('Faculty', c.student.faculty?.name, 145, 182, 190); field('Class year', c.student.classYear, 345, 182);
    field('Department', c.student.department?.name, 145, 216, 190); field('Academic year', c.exam.academicYear?.label, 345, 216);
    field('Program', c.student.program?.name, 145, 250, 190); field('Semester', c.exam.semester?.name, 345, 250);
    field('Examination period', `${c.exam.name} (${date(c.exam.startDate)} to ${date(c.exam.endDate)})`, 145, 284, 330);

    doc.roundedRect(145, 322, 130, 24, 12).fillAndStroke(valid ? '#ecfdf3' : '#fef2f2', valid ? '#16a34a' : '#dc2626');
    doc.fillColor(valid ? '#16a34a' : '#dc2626').font('Helvetica-Bold').fontSize(11).text(valid ? 'CLEARED' : 'REVOKED', 145, 329, { width: 130, align: 'center' });

    doc.image(qr, W - 150, 270, { fit: [105, 105] });
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(9).text(`Ref. No: ${c.verificationNo}`, 30, 366);
    doc.font('Helvetica').fillColor(GREY).fontSize(8).text(`Issued: ${date(c.issueDate)}   ·   Approved by: ${c.issuedBy?.fullName || '—'}`, 30, 380);
    if (!valid) { doc.save().rotate(-20, { origin: [W / 2, H / 2] }).fillColor('#dc2626').opacity(0.18).font('Helvetica-Bold').fontSize(90).text('REVOKED', 90, H / 2 - 50).restore(); }
  }, { size: [595, 420], margin: 0 });
  return { buffer, name: `${c.verificationNo}.pdf` };
}

/** Printable Student ID card (CR80, 85.6 x 54 mm): page 1 = front (photo, name, ID, programme), page 2 = back (card no., validity, QR). */
async function idCard(card, qrUrl) {
  const s = card.student;
  const photo = await photoBuffer(s);
  const qr = await QRCode.toBuffer(qrUrl, { margin: 1, width: 160 });
  const active = card.status === 'active' && (!card.expiresAt || new Date(card.expiresAt) > new Date());
  const buffer = await toBuffer((doc) => {
    const W = 243; const H = 153;
    // ---- front ----
    doc.rect(0, 0, W, H).fill('#ffffff');
    doc.rect(0, 0, W, 38).fill(NAVY);
    try { doc.image(LOGO, 8, 4, { fit: [30, 30] }); } catch { /* logo is optional */ }
    doc.fillColor('#fff').font('Helvetica-Bold').fontSize(12).text('SOS UNIVERSITY', 44, 9, { width: W - 50 });
    doc.font('Helvetica').fontSize(6.5).text('STUDENT IDENTITY CARD', 44, 24, { width: W - 50 });
    if (photo) { try { doc.image(photo, 10, 46, { fit: [62, 78], align: 'center' }); } catch { doc.rect(10, 46, 62, 78).lineWidth(0.5).stroke(GREY); } } else doc.rect(10, 46, 62, 78).lineWidth(0.5).stroke(GREY);
    const f = (label, value, y, w = 150) => { doc.fillColor(GREY).font('Helvetica').fontSize(5.5).text(label.toUpperCase(), 82, y, { width: w }); doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(8).text(value || '—', 82, y + 6.5, { width: w, height: 10, ellipsis: true }); };
    f('Name', s.fullName, 46); f('Student ID', s.studentId, 68); f('Program', s.program?.name, 90); f('Faculty', s.faculty?.name, 112);
    doc.rect(0, H - 6, W, 6).fill(BLUE);
    // ---- back ----
    doc.addPage({ size: [W, H], margin: 0 });
    doc.rect(0, 0, W, 14).fill(NAVY);
    doc.fillColor('#fff').font('Helvetica-Bold').fontSize(7).text('SOS UNIVERSITY', 0, 4, { width: W, align: 'center' });
    doc.image(qr, 10, 24, { fit: [70, 70] });
    const b = (label, value, y) => { doc.fillColor(GREY).font('Helvetica').fontSize(5.5).text(label.toUpperCase(), 92, y, { width: 140 }); doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(8).text(value || '—', 92, y + 6.5, { width: 140 }); };
    b('Card no.', card.cardNo, 24); b('Issued', date(card.issuedAt), 46); b('Valid until', date(card.expiresAt), 68);
    doc.roundedRect(92, 92, 70, 14, 7).fillAndStroke(active ? '#ecfdf3' : '#fef2f2', active ? '#16a34a' : '#dc2626');
    doc.fillColor(active ? '#16a34a' : '#dc2626').font('Helvetica-Bold').fontSize(7).text(active ? 'ACTIVE' : String(card.status).toUpperCase(), 92, 96, { width: 70, align: 'center' });
    doc.fillColor(GREY).font('Helvetica').fontSize(5.5).text('Scan the QR code to verify this card.', 10, 116, { width: W - 20, align: 'center' });
    doc.rect(0, H - 6, W, 6).fill(BLUE);
  }, { size: [243, 153], margin: 0 });
  return { buffer, name: `${card.cardNo}.pdf` };
}

async function receipt(paymentId) {
  const { payment: p, allocations } = await finance.getPayment(paymentId);
  const buffer = await toBuffer((doc) => {
    doc.rect(0, 0, doc.page.width, 80).fill(NAVY);
    try { doc.image(LOGO, 40, 12, { fit: [56, 56] }); } catch { /* optional */ }
    doc.fillColor('#fff').font('Helvetica-Bold').fontSize(20).text('SOS University', 110, 24).font('Helvetica').fontSize(11).text('Official Payment Receipt', 110, 50);
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(14).text(`Receipt ${p.receiptNo}`, 40, 110);
    if (p.status === 'reversed') doc.fillColor('#dc2626').fontSize(12).text('THIS PAYMENT HAS BEEN REVERSED', 40, 130);
    const row = (l, v, y) => { doc.fillColor(GREY).font('Helvetica').fontSize(10).text(l, 40, y, { width: 150 }); doc.fillColor(NAVY).font('Helvetica-Bold').text(String(v ?? '—'), 200, y, { width: 340 }); };
    row('Student', `${p.student.fullName} (${p.student.studentId})`, 160); row('Date', date(p.paidAt), 182); row('Method', p.method.replace('_', ' '), 204);
    row('Reference', p.externalReference, 226); row('Amount received', money(p.amount), 248);
    row('Status', p.status === 'verified' ? 'Verified' : p.status === 'recorded' ? 'Recorded (pending verification)' : 'Reversed', 270);
    let y = 310;
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(11).text('Applied to', 40, y); y += 20;
    allocations.forEach((a) => { doc.fillColor(NAVY).font('Helvetica').fontSize(10).text(a.invoice?.invoiceNo || '', 40, y).text(money(a.amount), 400, y, { width: 140, align: 'right' }); y += 18; });
    if (p.creditRemaining > 0) { doc.fillColor(GREY).text('Credit on account', 40, y).text(money(p.creditRemaining), 400, y, { width: 140, align: 'right' }); y += 18; }
    doc.fontSize(8).fillColor(GREY).text(`Recorded by ${p.recordedBy?.fullName || '—'}${p.verifiedBy ? ` · verified by ${p.verifiedBy.fullName}` : ''}`, 40, doc.page.height - 60);
  }, { size: 'A4', margin: 0 });
  return { buffer, name: `${p.receiptNo}.pdf` };
}

/** Official transcript of PUBLISHED results with semester GPAs and CGPA. Every issue is numbered and logged. */
async function transcript(req, studentId, { purpose } = {}) {
  const student = await Student.findById(studentId).populate([{ path: 'program', select: 'name' }, { path: 'faculty', select: 'name' }, { path: 'department', select: 'name' }, { path: 'degree', select: 'name' }]);
  const data = await marks.studentResults(studentId, { publishedOnly: true });
  const year = new Date().getUTCFullYear();
  const issue = await TranscriptIssue.create({ issueNo: `TR-${year}-${String(await Counter.next(`transcript:${year}`)).padStart(6, '0')}`, student: studentId, issuedBy: req.user._id, purpose, snapshot: { cgpa: data.cgpa, creditsEarned: data.creditsEarned, courses: data.results.length } });
  await audit.record(req, { action: 'exam.transcript.issue', entityType: 'Student', entityId: studentId, after: { issueNo: issue.issueNo } });
  const buffer = await toBuffer((doc) => {
    doc.rect(0, 0, doc.page.width, 80).fill(NAVY);
    try { doc.image(LOGO, 40, 12, { fit: [56, 56] }); } catch { /* optional */ }
    doc.fillColor('#fff').font('Helvetica-Bold').fontSize(20).text('SOS University', 110, 24).font('Helvetica').fontSize(11).text('Academic Transcript', 110, 50);
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(13).text(student.fullName, 40, 100).font('Helvetica').fontSize(9).fillColor(GREY)
      .text(`${student.studentId} · ${student.program?.name} · ${student.faculty?.name} · ${student.degree?.name}`, 40, 118);
    let y = 145;
    const bySem = new Map();
    data.results.forEach((r) => { const k = r.semester?.name || 'Semester'; (bySem.get(k) || bySem.set(k, []).get(k)).push(r); });
    for (const [sem, rs] of bySem) {
      if (y > doc.page.height - 120) { doc.addPage(); y = 50; }
      doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10).text(sem, 40, y); y += 15;
      doc.fillColor(GREY).font('Helvetica').fontSize(8).text('Code', 40, y).text('Course', 100, y).text('Credits', 360, y).text('Total', 410, y).text('Grade', 455, y).text('Points', 500, y); y += 12;
      rs.forEach((r) => { doc.fillColor(NAVY).fontSize(9).text(r.course.code, 40, y).text(r.course.title, 100, y, { width: 250 }).text(String(r.credits), 360, y).text(String(r.total ?? ''), 410, y).text(r.letter || '', 455, y).text(String(r.points ?? ''), 500, y); y += 14; });
      const sr = data.semesters.find((s) => s.semester?.name === sem);
      if (sr) { doc.fillColor(GREY).fontSize(8).text(`Semester GPA: ${sr.gpa ?? '—'}`, 40, y); y += 12; }
      y += 8;
    }
    if (!data.results.length) doc.fillColor(GREY).fontSize(10).text('No published results.', 40, y);
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(11).text(`Cumulative GPA: ${data.cgpa ?? '—'}      Credits earned: ${data.creditsEarned}`, 40, Math.min(y + 10, doc.page.height - 80));
    doc.fontSize(8).fillColor(GREY).font('Helvetica').text(`Transcript no. ${issue.issueNo} · issued ${date(new Date())} · only published results are shown`, 40, doc.page.height - 50);
  }, { size: 'A4', margin: 0 });
  return { buffer, name: `${student.studentId}-transcript.pdf`, issueNo: issue.issueNo };
}

module.exports = { clearanceCard, idCard, receipt, transcript };
