import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Check } from 'lucide-react';
import { Button, Card, Field } from '../../components/ui';
import { useAcademicOptions, useLookup } from '../../hooks/useLookups';
import { toApiError } from '../../services/api';

const STEPS = [
  { id: 'personal', label: 'Personal Info', fields: ['fullName', 'motherName', 'sex', 'dateOfBirth', 'nationality', 'district', 'studentId'] },
  { id: 'contact', label: 'Contact Info', fields: ['phone', 'email', 'guardianPhones'] },
  { id: 'admission', label: 'Admission Info', fields: ['enrollmentDate'] },
  { id: 'academic', label: 'Academic Info', fields: ['faculty', 'department', 'program', 'academicYear', 'semester', 'classYear', 'modeOfStudy', 'languageOfInstruction'] },
  { id: 'review', label: 'Documents & Review', fields: [] },
];

const NO_ID = '000000000000000000000000'; // matches nothing: used until the parent selection is made
const day = (v) => (v ? String(v).slice(0, 10) : '');
const idOf = (v) => (v && typeof v === 'object' ? v._id : v || '');

export function toFormValues(s) {
  if (!s) return { sex: '', nationality: 'Somali', modeOfStudy: 'Full time', languageOfInstruction: 'English', status: 'Applicant', enrollmentDate: new Date().toISOString().slice(0, 10) };
  const g = s.guardians?.[0] || {};
  return {
    studentId: s.studentId, fullName: s.fullName, motherName: s.motherName, sex: s.sex, dateOfBirth: day(s.dateOfBirth), nationality: s.nationality,
    district: s.address?.district, street: s.address?.street || '', phone: s.phone || '', email: s.email || '',
    guardianName: g.name || '', guardianRelationship: g.relationship || '', guardianPhones: (g.phones || []).join(', '),
    emergencyName: s.emergencyContact?.name || '', emergencyPhone: s.emergencyContact?.phone || '',
    sourceOfInformation: s.admission?.sourceOfInformation || '', verifiedByText: s.admission?.verifiedByText || s.admission?.verifiedBy?.fullName || '',
    enrollmentDate: day(s.admission?.enrollmentDate), certificateType: s.admission?.certificate?.type || '', schoolRollNumber: s.admission?.certificate?.schoolRollNumber || '',
    faculty: idOf(s.faculty), department: idOf(s.department), program: idOf(s.program), degree: idOf(s.degree), academicYear: idOf(s.academicYear), semester: idOf(s.semester),
    classYear: s.classYear, modeOfStudy: s.modeOfStudy, languageOfInstruction: s.languageOfInstruction, status: s.status,
  };
}

const list = (v) => (v || '').split(/[,;/]/).map((x) => x.trim()).filter(Boolean);

/** Form values -> API payload (same 32 fields as the admissions Excel form). */
export function toPayload(v, { editing }) {
  const guardian = { name: v.guardianName || undefined, relationship: v.guardianRelationship || undefined, phones: list(v.guardianPhones), isPrimary: true };
  return {
    ...(!editing && v.studentId ? { studentId: v.studentId.trim().toUpperCase() } : {}),
    ...(!editing ? { status: v.status } : {}),
    fullName: v.fullName.trim(), motherName: v.motherName.trim(), sex: v.sex, dateOfBirth: v.dateOfBirth || undefined, nationality: v.nationality,
    address: { district: v.district, street: v.street || undefined },
    phone: v.phone || undefined, email: v.email || undefined,
    guardians: guardian.name || guardian.relationship || guardian.phones.length ? [guardian] : [],
    emergencyContact: { name: v.emergencyName || undefined, phone: v.emergencyPhone || undefined },
    admission: {
      sourceOfInformation: v.sourceOfInformation || undefined, verifiedByText: v.verifiedByText || undefined, enrollmentDate: v.enrollmentDate,
      certificate: { type: v.certificateType || undefined, schoolRollNumber: v.schoolRollNumber || undefined },
    },
    faculty: v.faculty, department: v.department, program: v.program, degree: v.degree, academicYear: v.academicYear, semester: v.semester,
    classYear: v.classYear, modeOfStudy: v.modeOfStudy, languageOfInstruction: v.languageOfInstruction,
  };
}

function Select({ label, options, ...rest }) {
  return (
    <Field as="select" label={label} {...rest}>
      <option value="">Select…</option>
      {options.map((o) => (typeof o === 'string' ? <option key={o} value={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label}</option>))}
    </Field>
  );
}

/**
 * Five-step admission wizard (Personal -> Contact -> Admission -> Academic -> Documents & Review) used for registering and editing students.
 * `onSubmit(payload, files)` returns a promise; field-level server errors are shown next to their inputs.
 */
export default function StudentForm({ student, onSubmit, onCancel, canSetStatus = true }) {
  const editing = !!student;
  const [step, setStep] = useState(0);
  const [files, setFiles] = useState({ photo: null, certificate: null });
  const [serverError, setServerError] = useState(null);
  const [duplicates, setDuplicates] = useState(null);
  const [override, setOverride] = useState('');
  const { register, handleSubmit, trigger, watch, setValue, setError, getValues, formState: { errors, isSubmitting } } = useForm({ defaultValues: toFormValues(student) });

  const v = watch();
  const districts = useLookup('district');
  const nationalities = useLookup('nationality');
  const sources = useLookup('sourceOfInformation');
  const certTypes = useLookup('certificateType');
  const relationships = useLookup('guardianRelationship');
  const modes = useLookup('modeOfStudy');
  const languages = useLookup('languageOfInstruction');
  const lookupYears = useLookup('classYear');
  const faculties = useAcademicOptions('faculties');
  const departments = useAcademicOptions('departments', undefined, v.faculty ? { faculty: v.faculty } : { faculty: NO_ID });
  const programs = useAcademicOptions('programs', undefined, v.department ? { department: v.department } : { department: NO_ID });
  const years = useAcademicOptions('academic-years', (y) => y.label);
  const semesters = useAcademicOptions('semesters', undefined, v.academicYear ? { academicYear: v.academicYear } : { academicYear: NO_ID });

  const program = useMemo(() => programs.find((p) => p.value === v.program)?.raw, [programs, v.program]);
  const classYears = program?.classYears?.length ? program.classYears : lookupYears;
  const req = (label) => ({ required: `${label} is required` });

  const reg = (name, label, opts = {}) => ({ ...register(name, opts.required === false ? {} : opts.rules || (opts.required ? req(label) : {})), error: errors[name]?.message });

  const next = async () => {
    const ok = await trigger(STEPS[step].fields.filter((f) => f !== 'guardianPhones'));
    if (ok) setStep((s) => s + 1);
  };

  const submit = async (values) => {
    setServerError(null);
    const payload = toPayload({ ...values, degree: program?.degree?._id || program?.degree || values.degree }, { editing });
    if (editing) payload.version = student.__v;
    if (override) payload.overrideReason = override;
    try {
      await onSubmit(payload, files);
    } catch (e) {
      const err = toApiError(e);
      if (err.code === 'DUPLICATE_SUSPECTED') { setDuplicates(err.details); return; }
      const map = { 'body.address.district': 'district', 'body.address.street': 'street', 'body.admission.enrollmentDate': 'enrollmentDate' };
      let jumpTo = null;
      err.details.forEach((d) => {
        const name = map[d.field] || String(d.field || '').replace(/^body\./, '');
        if (name && name in getValues()) { setError(name, { message: d.message }); const idx = STEPS.findIndex((s) => s.fields.includes(name)); if (idx >= 0 && (jumpTo === null || idx < jumpTo)) jumpTo = idx; }
      });
      if (jumpTo !== null) setStep(jumpTo);
      setServerError(err.message);
    }
  };

  const guardianPhonesOk = (val) => list(val).every((p) => /^\+?\d{7,15}$/.test(p.replace(/[\s()-]/g, ''))) || 'Phone numbers must be 7–15 digits, separated by commas';

  return (
    <form onSubmit={handleSubmit(submit)} noValidate>
      <ol className="mb-5 flex items-center gap-2 overflow-x-auto" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s.id} className="flex flex-1 flex-col items-center gap-1 text-center">
            <span aria-current={i === step ? 'step' : undefined} className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${i < step ? 'bg-success-600 text-white' : i === step ? 'bg-primary-600 text-white' : 'bg-slate-200 text-muted'}`}>{i < step ? <Check size={14} /> : i + 1}</span>
            <span className={`whitespace-nowrap text-xs ${i === step ? 'font-semibold text-primary-700' : 'text-muted'}`}>{s.label}</span>
          </li>
        ))}
      </ol>

      {serverError && <div role="alert" className="mb-4 rounded-lg border border-danger-600/30 bg-danger-50 p-3 text-sm text-danger-600">{serverError}</div>}

      <Card title={STEPS[step].label}>
        <div className="grid gap-4 sm:grid-cols-2">
          {step === 0 && <>
            <Field label="Student ID Number" hint={editing ? 'Permanent — cannot be changed' : 'Leave blank to generate automatically (STU + year + number)'} disabled={editing} {...register('studentId', { pattern: { value: /^STU\d{7,9}$/, message: 'Format: STU20260001' } })} error={errors.studentId?.message} />
            <Select label="Sex" required options={['Male', 'Female']} {...reg('sex', 'Sex', { required: true })} />
            <Field label="Student Name" required className="sm:col-span-2" {...reg('fullName', 'Student name', { rules: { required: 'Student name is required', minLength: { value: 3, message: 'Too short' } } })} />
            <Field label="Mother's Name" required className="sm:col-span-2" {...reg('motherName', "Mother's name", { rules: { required: "Mother's name is required", minLength: { value: 3, message: 'Too short' } } })} />
            <Field label="Date of Birth" type="date" hint="Required before the student can become Active" max={new Date().toISOString().slice(0, 10)} {...reg('dateOfBirth', 'DOB', { required: false })} />
            <Select label="Nationality" required options={nationalities} {...reg('nationality', 'Nationality', { required: true })} />
            <Select label="District Address" required options={districts} {...reg('district', 'District', { required: true })} />
            <Field label="Street Address" {...register('street')} />
          </>}
          {step === 1 && <>
            <Field label="Student Phone Number" inputMode="tel" {...reg('phone', 'Phone', { rules: { pattern: { value: /^\+?[\d\s()-]{7,20}$/, message: 'Enter a valid phone number' } } })} />
            <Field label="Student Email" type="email" {...reg('email', 'Email', { required: false })} />
            <Field label="Guardian Name" {...register('guardianName')} />
            <Select label="Guardian Relationship" options={relationships} {...register('guardianRelationship')} />
            <Field label="Guardian Phone Number(s)" className="sm:col-span-2" hint="Separate several numbers with commas" {...reg('guardianPhones', 'Guardian phone', { rules: { validate: guardianPhonesOk } })} />
            <Field label="Emergency Contact Name" {...register('emergencyName')} />
            <Field label="Emergency Contact Phone Number" inputMode="tel" {...reg('emergencyPhone', 'Emergency phone', { rules: { pattern: { value: /^\+?[\d\s()-]{7,20}$/, message: 'Enter a valid phone number' } } })} />
          </>}
          {step === 2 && <>
            <Select label="Source of Information" options={sources} {...register('sourceOfInformation')} />
            <Field label="Verified By" hint="Staff member who verified the documents" {...register('verifiedByText')} />
            <Field label="Enrollment Date" type="date" required {...reg('enrollmentDate', 'Enrollment date', { required: true })} />
            <Select label="Certificate Type" options={certTypes} {...register('certificateType')} />
            <Field label="School Roll Number" {...register('schoolRollNumber')} />
          </>}
          {step === 3 && <>
            <Field label="University" disabled value="SOS University (set from the faculty)" readOnly />
            <Select label="Faculty" required options={faculties} {...register('faculty', { ...req('Faculty'), onChange: () => { setValue('department', ''); setValue('program', ''); } })} error={errors.faculty?.message} />
            <Select label="Department" required options={departments} {...register('department', { ...req('Department'), onChange: () => setValue('program', '') })} error={errors.department?.message} />
            <Select label="Program" required options={programs} {...register('program', { ...req('Program'), onChange: () => setValue('classYear', '') })} error={errors.program?.message} />
            <Field label="Degree" disabled readOnly value={program ? program.degree?.name || '(from program)' : ''} hint="Set automatically from the program" />
            <Select label="Academic Year" required options={years} {...register('academicYear', { ...req('Academic year'), onChange: () => setValue('semester', '') })} error={errors.academicYear?.message} />
            <Select label="Semester" required options={semesters} {...reg('semester', 'Semester', { required: true })} />
            <Select label="Class Year" required options={classYears} {...reg('classYear', 'Class year', { required: true })} />
            <Select label="Mode of Study" required options={modes} {...reg('modeOfStudy', 'Mode of study', { required: true })} />
            <Select label="Language of Instruction" required options={languages} {...reg('languageOfInstruction', 'Language', { required: true })} />
            {!editing && canSetStatus && (
              <Select label="Student Status" options={['Applicant', 'Admitted', 'Active']} hint="Applicants are admitted later. Active requires a date of birth." {...register('status')} />
            )}
          </>}
          {step === 4 && <>
            {!editing && <>
              <div>
                <label htmlFor="photo" className="mb-1 block text-sm font-medium">Student Photo (JPG/PNG, max 2 MB)</label>
                <input id="photo" type="file" accept="image/jpeg,image/png" onChange={(e) => setFiles((f) => ({ ...f, photo: e.target.files[0] || null }))} className="block w-full text-sm" />
              </div>
              <div>
                <label htmlFor="cert" className="mb-1 block text-sm font-medium">Certificate Attachment (PDF/JPG/PNG, max 5 MB)</label>
                <input id="cert" type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFiles((f) => ({ ...f, certificate: e.target.files[0] || null }))} className="block w-full text-sm" />
              </div>
            </>}
            <dl className="grid gap-x-6 gap-y-1 text-sm sm:col-span-2 sm:grid-cols-2">
              {[['Student', v.fullName], ["Mother's name", v.motherName], ['Sex', v.sex], ['Date of birth', v.dateOfBirth || '—'], ['District', v.district], ['Phone', v.phone || '—'],
                ['Program', program?.name || '—'], ['Class year', v.classYear], ['Mode / language', `${v.modeOfStudy} · ${v.languageOfInstruction}`], ['Enrollment date', v.enrollmentDate]]
                .map(([k, val]) => <div key={k} className="flex justify-between gap-3 border-b border-line py-1"><dt className="text-muted">{k}</dt><dd className="font-medium">{val}</dd></div>)}
            </dl>
            {editing && <p className="text-sm text-muted sm:col-span-2">The photo and documents are managed from the student profile. Status changes go through the admission workflow.</p>}
          </>}
        </div>

        {duplicates && (
          <div role="alert" className="mt-4 rounded-lg border border-warning-600/40 bg-warning-50 p-3 text-sm">
            <p className="font-semibold">A student with the same name and mother's name already exists:</p>
            <ul className="my-2 list-disc pl-5">{duplicates.map((d) => <li key={d.studentId}>{d.studentId} — {d.fullName} ({d.status})</li>)}</ul>
            <Field label="If this is a different person, explain why (kept in the audit log)" value={override} onChange={(e) => setOverride(e.target.value)} />
          </div>
        )}
      </Card>

      <div className="mt-4 flex justify-between">
        <Button variant="secondary" onClick={step === 0 ? onCancel : () => setStep((s) => s - 1)}>{step === 0 ? 'Cancel' : 'Back'}</Button>
        {step < STEPS.length - 1
          ? <Button onClick={next}>Next Step →</Button>
          : <Button type="submit" loading={isSubmitting} disabled={!!duplicates && override.trim().length < 5}>{duplicates ? 'Register anyway' : editing ? 'Save changes' : 'Register student'}</Button>}
      </div>
    </form>
  );
}

