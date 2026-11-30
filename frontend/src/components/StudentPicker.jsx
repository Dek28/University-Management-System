import { useState } from 'react';
import { Badge, Button, Field } from './ui';
import { useApiQuery, useDebounced } from '../hooks/useApi';
import { studentService } from '../services/universityService';

/** Search-and-select for a student (by ID or name). Calls onChange(studentOrNull). */
export default function StudentPicker({ value, onChange, label = 'Student', filter = {} }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const found = useApiQuery(() => (dq.trim().length >= 2 && !value ? studentService.list({ q: dq, limit: 6, ...filter }) : Promise.resolve({ data: [] })), [dq, value?._id]);
  if (value) {
    return (
      <div>
        <p className="mb-1 text-sm font-medium">{label}</p>
        <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm">
          <span><strong>{value.fullName}</strong> · {value.studentId} <Badge tone={value.status === 'Active' ? 'green' : 'amber'}>{value.status}</Badge></span>
          <Button variant="ghost" onClick={() => { onChange(null); setQ(''); }}>Change</Button>
        </div>
      </div>
    );
  }
  return (
    <div>
      <Field label={label} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a Student ID or name (2+ characters)" autoComplete="off" />
      {dq.trim().length >= 2 && (
        <ul className="mt-1 divide-y divide-line rounded-lg border border-line bg-white">
          {(found.data?.data || []).map((s) => (
            <li key={s._id}><button type="button" className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-surface" onClick={() => onChange(s)}>
              <span>{s.studentId} — {s.fullName}</span><Badge tone={s.status === 'Active' ? 'green' : 'amber'}>{s.status}</Badge></button></li>
          ))}
          {found.data && !found.data.data.length && <li className="px-3 py-2 text-sm text-muted">No students found.</li>}
        </ul>
      )}
    </div>
  );
}
