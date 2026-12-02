/** Builds the complete demo dataset in memory (no writes). */
const { createContext, finalizeStages } = require('./context');
const structure = require('./structure');
const students = require('./students');
const teaching = require('./teaching');
const assessment = require('./assessment');
const finance = require('./finance');
const lifecycle = require('./lifecycle');
const campus = require('./campus');

const DEFAULTS = { students: 300, lecturers: 20, adminStaff: 10, attendance: 2000, invoices: 300, payments: 250, announcements: 10, events: 8, seed: 20260101 };

/** Defaults + overrides from the command line (numbers only). */
function normalizeOptions(raw = {}) {
  const out = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) {
    if (raw[k] === undefined || raw[k] === true) continue;
    const n = Number(raw[k]);
    if (!Number.isFinite(n) || n < 0) throw new Error(`--${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)} must be a non-negative number`);
    out[k] = Math.floor(n);
  }
  out.asOf = raw.asOf || undefined;
  out.forcePasswordChange = !!raw.forcePasswordChange;
  return out;
}

async function buildPlan(rawOptions, { passwordHash }) {
  const opts = normalizeOptions(rawOptions);
  const ctx = await createContext(opts);
  ctx.s.passwordHash = passwordHash;
  await structure(ctx);
  await students(ctx);
  await teaching(ctx);
  await assessment(ctx);
  await finance(ctx);
  await lifecycle(ctx);
  await campus(ctx);
  const stages = finalizeStages(ctx);
  return {
    opts, stages, counters: [...ctx.counters.values()], accounts: ctx.s.accounts, notes: ctx.s.skipped || [],
    reused: { university: !stages.some((st) => st.model === 'University'), academicYears: !stages.some((st) => st.model === 'AcademicYear') },
    counts: Object.fromEntries(stages.map((st) => [st.model, st.docs.length])),
    asOf: ctx.today, studentAccounts: ctx.s.studentAccounts,
  };
}

module.exports = { buildPlan, normalizeOptions, DEFAULTS };
