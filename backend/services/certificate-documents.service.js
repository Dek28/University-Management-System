const path = require('path');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const Student = require('../models/Student');
const { Certificate, GraduationRecord, Alumni } = require('../models/lifecycle');
const AppError = require('../utilities/AppError');
const { studentScope, scoped } = require('./scope.service');
const audit = require('./audit.service');

const LOGO = path.join(__dirname, '..', 'assets', 'logo.jpeg');
const NAVY = '#0b1f4b'; const GREY = '#5b6785';
const PUBLIC_URL = process.env.PUBLIC_APP_URL || 'http://localhost:5173';
const longDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Degree / certificate PDF (landscape A4) with a QR code that opens the public verification page. */
async function certificatePdf(req, certificateId) {
  const cert = await Certificate.findById(certificateId);
  if (!cert) throw AppError.notFound('Certificate not found');
  if (!(await Student.exists(scoped({ _id: cert.student }, await studentScope(req.user))))) throw AppError.notFound('Certificate not found');
  const [rec, alumnus] = await Promise.all([GraduationRecord.findById(cert.graduationRecord), Alumni.findOne({ student: cert.student })]);
  const s = alumnus.snapshot;
  const qr = await QRCode.toBuffer(`${PUBLIC_URL}/verify/certificate/${cert.verificationCode}`, { margin: 1, width: 200 });
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0 });
  const chunks = []; doc.on('data', (c) => chunks.push(c));
  const done = new Promise((r) => doc.on('end', () => r(Buffer.concat(chunks))));
  const W = doc.page.width; const H = doc.page.height;
  doc.rect(20, 20, W - 40, H - 40).lineWidth(3).stroke(NAVY);
  doc.rect(30, 30, W - 60, H - 60).lineWidth(0.8).stroke(NAVY);
  try { doc.image(LOGO, W / 2 - 40, 48, { fit: [80, 80] }); } catch { /* logo optional */ }
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(30).text('SOS UNIVERSITY', 0, 140, { align: 'center', width: W });
  doc.font('Helvetica').fontSize(13).fillColor(GREY).text(cert.type === 'degree' ? 'DEGREE CERTIFICATE' : 'CERTIFICATE OF COMPLETION', 0, 182, { align: 'center', width: W });
  doc.fontSize(12).text('This is to certify that', 0, 225, { align: 'center', width: W });
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(30).text(s.fullName, 0, 248, { align: 'center', width: W });
  doc.font('Helvetica').fontSize(13).fillColor(GREY).text('has fulfilled all the requirements of the program', 0, 300, { align: 'center', width: W });
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(19).text(`${s.degree} - ${s.program}`, 0, 326, { align: 'center', width: W });
  doc.font('Helvetica').fontSize(12).fillColor(GREY).text(`${s.faculty} - ${s.department}`, 0, 356, { align: 'center', width: W });
  doc.text(`Conferred on ${longDate(rec.graduationDate)}`, 0, 380, { align: 'center', width: W });
  doc.image(qr, 60, H - 160, { fit: [95, 95] });
  doc.fontSize(9).fillColor(NAVY).font('Helvetica-Bold').text(`Certificate no. ${cert.number}`, 165, H - 130).font('Helvetica').fillColor(GREY)
    .text(`Verification code: ${cert.verificationCode}`, 165, H - 115).text(`Student ID: ${alumnus.studentId}   Degree no.: ${rec.degreeNo}`, 165, H - 100)
    .text('Scan the QR code or enter the code at the verification page to confirm this document.', 165, H - 85);
  if (cert.revokedAt) doc.save().rotate(-20, { origin: [W / 2, H / 2] }).fillColor('#dc2626').opacity(0.2).font('Helvetica-Bold').fontSize(110).text('REVOKED', 120, H / 2 - 60).restore();
  doc.end();
  await audit.record(req, { action: 'certificate.print', entityType: 'Certificate', entityId: certificateId });
  return { buffer: await done, name: `${cert.number}.pdf` };
}

module.exports = { certificatePdf };
