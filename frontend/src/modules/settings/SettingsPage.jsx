import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Badge, Button, Card, DataTable, Field, PageHeader } from '../../components/ui';
import { useApiQuery } from '../../hooks/useApi';
import { invalidateOptions } from '../../hooks/useLookups';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { lookupService } from '../../services/universityService';
import { toApiError } from '../../services/api';

// Configurable lists used by the admission form (seeded from the university's Excel dropdowns).
const TYPES = [
  ['district', 'Districts'], ['sourceOfInformation', 'Source of information'], ['nationality', 'Nationalities'], ['certificateType', 'Certificate types'],
  ['guardianRelationship', 'Guardian relationships'], ['modeOfStudy', 'Modes of study'], ['languageOfInstruction', 'Languages of instruction'], ['classYear', 'Class years'],
];

export default function SettingsPage() {
  const toast = useToast();
  const { can } = useAuth();
  const canManage = can('settings.manage');
  const [type, setType] = useState(TYPES[0][0]);
  const [label, setLabel] = useState('');
  const list = useApiQuery(() => lookupService.list(type, true), [type]);

  const add = async (e) => {
    e.preventDefault();
    try { await lookupService.create(type, label); toast.success('Value added'); setLabel(''); invalidateOptions('lookup:'); list.reload(); } catch (err) { toast.error(toApiError(err).message); }
  };
  const toggle = async (row) => {
    try { await lookupService.update(row._id, { active: !row.active }); invalidateOptions('lookup:'); list.reload(); } catch (err) { toast.error(toApiError(err).message); }
  };
  const columns = [
    { key: 'label', header: 'Value' }, { key: 'active', header: 'Status', render: (r) => <Badge tone={r.active ? 'green' : 'grey'}>{r.active ? 'In use' : 'Hidden'}</Badge> },
    ...(canManage ? [{ key: 'a', header: '', render: (r) => <Button variant="secondary" onClick={() => toggle(r)}>{r.active ? 'Hide' : 'Show'}</Button> }] : []),
  ];
  return (
    <>
      <PageHeader title="Settings" subtitle="Lists used by the admission and registration forms" />
      <div className="grid gap-4 lg:grid-cols-[15rem_1fr]">
        <Card className="h-fit"><nav aria-label="Lists"><ul className="space-y-1">{TYPES.map(([id, name]) => (
          <li key={id}><button aria-current={type === id} onClick={() => setType(id)} className={`w-full rounded-lg px-3 py-2 text-left text-sm ${type === id ? 'bg-primary-50 font-semibold text-primary-700' : 'hover:bg-surface'}`}>{name}</button></li>))}</ul></nav></Card>
        <Card title={TYPES.find(([id]) => id === type)[1]} className="!p-0">
          {canManage && <form onSubmit={add} className="flex items-end gap-2 border-b border-line p-4"><Field label="Add a value" className="flex-1" value={label} onChange={(e) => setLabel(e.target.value)} /><Button type="submit" disabled={!label.trim()}><Plus size={16} /> Add</Button></form>}
          <DataTable columns={columns} rows={list.data?.data} loading={list.loading} error={list.error} onRetry={list.reload} />
          <p className="border-t border-line p-4 text-xs text-muted">Hidden values stay on existing student records but can no longer be chosen for new ones.</p>
        </Card>
      </div>
    </>
  );
}
