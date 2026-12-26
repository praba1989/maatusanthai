import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';

import { api } from '../auth';
import { ActiveChip, ConfirmButton, Empty, ErrorNotice, Loading, Table, TableBar } from '../components';
import { useI18n } from '../i18n';
import { useListPages } from '../paging';
import { unwrap } from '../query';
import { matches, SearchBox, useSearch } from '../search';

export function StaffPage() {
  const { t } = useI18n();
  const client = useQueryClient();
  const list = useQuery({ queryKey: ['staff'], queryFn: () => unwrap(api.GET('/admin/staff')) });
  const search = useSearch();
  const found = list.data?.filter((s) => matches(search.value, s.name, s.email));
  const { rows, pager } = useListPages(found, search.value);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'moderator' | 'super_admin'>('moderator');

  const add = useMutation({
    mutationFn: () => unwrap(api.POST('/admin/staff', { body: { email, name, password, role } })),
    onSuccess: () => {
      setEmail('');
      setName('');
      setPassword('');
    },
    onSettled: () => void client.invalidateQueries({ queryKey: ['staff'] }),
  });
  const toggle = useMutation({
    mutationFn: ({ id, active }: { id: number; active: boolean }) =>
      unwrap(api.PATCH('/admin/staff/{staff_id}', { params: { path: { staff_id: id } }, body: { active, name: null, password: null, role: null } })),
    onSettled: () => void client.invalidateQueries({ queryKey: ['staff'] }),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    add.mutate();
  }

  const roleName = (r: string) => (r === 'super_admin' ? t.admin.staff.superAdmin : t.admin.staff.moderator);
  return (
    <>
    <div className="panel">
      <TableBar pager={pager}>
        <SearchBox search={search} hint={t.admin.search.staff} />
      </TableBar>
      {toggle.isError && <ErrorNotice />}
      {list.isPending && <Loading />}
      {list.isError && <ErrorNotice onRetry={() => void list.refetch()} />}
      {found?.length === 0 && <Empty>{t.admin.search.nothing}</Empty>}
      {found && found.length > 0 && (
        <Table head={[t.admin.field.name, t.admin.field.email, t.admin.field.role, t.admin.field.active, '']}>
          {rows.map((s) => (
            <tr key={s.id} className={s.active ? '' : 'muted'}>
              <td><strong>{s.name}</strong></td>
              <td>{s.email}</td>
              <td>{roleName(s.role)}</td>
              <td><ActiveChip active={s.active} /></td>
              <td className="row-actions">
                <ConfirmButton label={s.active ? t.admin.common.turnOff : t.admin.common.turnOn} disabled={toggle.isPending} onYes={() => toggle.mutate({ id: s.id, active: !s.active })} />
              </td>
            </tr>
          ))}
        </Table>
      )}
    </div>
      <form className="card inline-form" onSubmit={submit}>
        <h3>{t.admin.staff.addStaff}</h3>
        <input aria-label={t.admin.field.name} placeholder={t.admin.field.name} required value={name} onChange={(e) => setName(e.target.value)} />
        <input aria-label={t.admin.field.email} placeholder={t.admin.field.email} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <input aria-label={t.admin.staff.password} placeholder={t.admin.staff.password} type="password" autoComplete="new-password" minLength={12} required value={password} onChange={(e) => setPassword(e.target.value)} />
        <select aria-label={t.admin.field.role} value={role} onChange={(e) => setRole(e.target.value === 'super_admin' ? 'super_admin' : 'moderator')}>
          <option value="moderator">{t.admin.staff.moderator}</option>
          <option value="super_admin">{t.admin.staff.superAdmin}</option>
        </select>
        <button type="submit" className="primary" disabled={add.isPending}>
          {t.admin.common.add}
        </button>
        {add.isError && <ErrorNotice />}
      </form>
    </>
  );
}
