const { GradingScheme } = require('../models/exams');
const AppError = require('../utilities/AppError');
const audit = require('./audit.service');

const round2 = (n) => Math.round(n * 100) / 100;

async function getActive({ required = true } = {}) {
  const scheme = await GradingScheme.findOne({ isActive: true });
  if (!scheme && required) throw AppError.businessRule('No grading scheme is configured. An administrator must activate one first.');
  return scheme;
}

/** Grade for a total: the band with the highest `min` that the total reaches (no gaps for decimal totals). */
function gradeFor(scheme, total) {
  if (total === null || total === undefined || !scheme) return {};
  const band = [...scheme.bands].sort((a, b) => b.min - a.min).find((b) => total >= b.min);
  return { letter: band?.letter, points: band?.points, passed: total >= scheme.passMark };
}

/** Weighted total (0-100): sum(mark / max * weight). Returns null until every component has a mark. */
function computeTotal(components, marksByComponent) {
  if (!components.length) return null;
  let total = 0;
  for (const c of components) {
    const m = marksByComponent.get(String(c._id));
    if (m === undefined) return null;
    total += (m / c.maxMark) * c.weight;
  }
  return round2(total);
}

/** GPA = sum(points x credits) / sum(credits) over the given results. */
function gpa(results) {
  const credits = results.reduce((a, r) => a + r.credits, 0);
  if (!credits) return null;
  return round2(results.reduce((a, r) => a + r.points * r.credits, 0) / credits);
}

function validateBands({ bands, passMark, scale }) {
  const problems = [];
  const mins = bands.map((b) => b.min);
  if (new Set(mins).size !== mins.length) problems.push('Two bands start at the same mark');
  if (!mins.includes(0)) problems.push('One band must start at 0 so every mark gets a grade');
  bands.forEach((b) => {
    if (b.min < 0 || b.min > 100 || b.max > 100 || b.max < b.min) problems.push(`Band ${b.letter}: marks must be between 0 and 100 and max must not be below min`);
    if (b.points > scale) problems.push(`Band ${b.letter}: grade points exceed the scale (${scale})`);
  });
  const sorted = [...bands].sort((a, b) => a.min - b.min);
  for (let i = 1; i < sorted.length; i += 1) if (sorted[i].points < sorted[i - 1].points) problems.push('Higher marks must not earn fewer grade points');
  if (Math.max(...bands.map((b) => b.max)) < 100) problems.push('The top band must reach 100');
  if (!sorted.some((b) => b.min <= passMark)) problems.push('Pass mark is below the lowest band');
  if (problems.length) throw AppError.badRequest('Invalid grading scheme', problems.map((message) => ({ field: 'bands', message })));
}

async function create(req, data) {
  validateBands(data);
  const doc = await GradingScheme.create({ ...data, isActive: false, createdBy: req.user._id });
  await audit.record(req, { action: 'exam.grading.create', entityType: 'GradingScheme', entityId: doc._id, after: doc });
  return doc;
}

async function activate(req, id) {
  const scheme = await GradingScheme.findById(id);
  if (!scheme) throw AppError.notFound('Grading scheme not found');
  const before = await GradingScheme.findOne({ isActive: true });
  await GradingScheme.updateMany({ _id: { $ne: id } }, { isActive: false });
  scheme.isActive = true;
  await scheme.save();
  await audit.record(req, { action: 'exam.grading.activate', entityType: 'GradingScheme', entityId: id, before: { active: before?._id }, after: { active: id }, reason: 'Only affects results computed or submitted after activation' });
  return scheme;
}

const list = () => GradingScheme.find().sort({ createdAt: -1 });

module.exports = { getActive, gradeFor, computeTotal, gpa, validateBands, create, activate, list, round2 };
