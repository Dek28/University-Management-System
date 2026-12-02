/** Reference graph of the application, read from the Mongoose schemas (nothing is hard-coded per field). */
const mongoose = require('mongoose');
const { loadModels } = require('./plan/context');

// Fields that record WHO did something (a user acting on a record), as opposed to what the record is about.
const ACTOR_FIELDS = new Set(['createdBy', 'updatedBy', 'issuedBy', 'recordedBy', 'enteredBy', 'verifiedBy', 'approvedBy', 'submittedBy', 'publishedBy', 'decidedBy', 'uploadedBy',
  'requestedBy', 'takenBy', 'registeredBy', 'changedBy', 'assignedTo', 'by', 'author', 'waivedBy', 'cancelledBy', 'initiatedBy']);
// Baseline configuration: a demo record may point at it and it may be pointed at by derived records; it is never deleted by reference.
const CONFIG_MODELS = new Set(['Role', 'Permission', 'Lookup', 'SystemSetting', 'University', 'Degree', 'AcademicYear', 'Semester', 'AssessmentType', 'GradingScheme', 'ClearanceType', 'ClearancePolicy', 'Counter']);
// Models the demo tools must never delete, even if a registry row claims otherwise.
const PROTECTED_MODELS = new Set(['Role', 'Permission', 'Lookup', 'SystemSetting', 'Counter', 'AuditLog', 'GradingScheme', 'AssessmentType', 'ClearanceType', 'ClearancePolicy']);
// Append-only history: kept after cleanup (demo entries stay as the audit trail) and ignored when looking for referrers.
const HISTORY_MODELS = new Set(['AuditLog']);

const refName = (r) => (typeof r === 'string' ? r : r?.modelName);

function walk(schema, prefix, out) {
  schema.eachPath((p, type) => {
    const full = prefix + p;
    const opts = type.options || {};
    if (type.instance === 'ObjectId' && opts.ref) { out.push({ path: full, target: refName(opts.ref) }); return; }
    if (type.instance === 'Array') {
      if (type.schema) { walk(type.schema, `${full}.`, out); return; }
      const inner = type.embeddedSchemaType || type.caster;
      const r = inner?.options?.ref || (Array.isArray(opts.type) ? opts.type[0]?.ref : undefined);
      if (r) out.push({ path: full, target: refName(r) });
      return;
    }
    if (type.schema) walk(type.schema, `${full}.`, out);
  });
}

const cache = new Map();
function edgesOf(modelName) {
  if (cache.has(modelName)) return cache.get(modelName);
  loadModels();
  const out = [];
  walk(mongoose.model(modelName).schema, '', out);
  const edges = out.filter((e) => e.target).map((e) => ({ ...e, actor: ACTOR_FIELDS.has(e.path.split('.').pop()) }));
  // EventRegistration.participant is polymorphic (student or staff) and carries no `ref`.
  if (modelName === 'EventRegistration') edges.push({ path: 'participant', target: 'Student', actor: false, when: { participantType: 'student' } }, { path: 'participant', target: 'Staff', actor: false, when: { participantType: 'staff' } });
  cache.set(modelName, edges);
  return edges;
}

/** Application model names (excludes the demo tool's own registry models). */
function appModels() {
  loadModels();
  return mongoose.modelNames().filter((n) => !['DemoBatch', 'DemoRegistry'].includes(n));
}

/** All values found at a dotted path, flattened through arrays. */
function valuesAt(doc, path) {
  let cur = [doc];
  for (const part of path.split('.')) {
    const next = [];
    for (const c of cur) { if (c == null) continue; const v = c[part]; if (Array.isArray(v)) next.push(...v); else if (v !== undefined) next.push(v); }
    cur = next;
  }
  return cur.filter((v) => v != null);
}

module.exports = { edgesOf, appModels, valuesAt, ACTOR_FIELDS, CONFIG_MODELS, PROTECTED_MODELS, HISTORY_MODELS };
