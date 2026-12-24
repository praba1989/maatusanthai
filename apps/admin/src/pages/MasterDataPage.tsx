import type { ApiComponents } from '@maatusanthai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';

import { api, useAuth } from '../auth';
import { ActiveChip, ConfirmButton, ErrorNotice, Loading, Table, TableBar } from '../components';
import { useI18n } from '../i18n';
import { useListPages } from '../paging';
import { unwrap } from '../query';

type Item = ApiComponents['schemas']['MasterItem'];
type Kind = 'animal-types' | 'breeds' | 'rejection-reasons';

export function MasterDataPage() {
  const { t } = useI18n();
  const { staff } = useAuth();
  const canEdit = staff?.role === 'super_admin';
  const client = useQueryClient();
  const [kind, setKind] = useState<Kind>('animal-types');

  const types = useQuery({ queryKey: ['master', 'animal-types'], queryFn: () => unwrap(api.GET('/admin/master-data/animal-types')) });
  const breeds = useQuery({ queryKey: ['master', 'breeds'], queryFn: () => unwrap(api.GET('/admin/master-data/breeds', { params: { query: {} } })) });
  const reasons = useQuery({ queryKey: ['master', 'rejection-reasons'], queryFn: () => unwrap(api.GET('/admin/master-data/rejection-reasons')) });
  const current = { 'animal-types': types, breeds, 'rejection-reasons': reasons }[kind];
  const { rows, pager } = useListPages(current.data, kind);

  const toggle = useMutation({
    mutationFn: async (item: Item) => {
      const active = !item.active;
      if (kind === 'animal-types') {
        return unwrap(api.PATCH('/admin/master-data/animal-types/{type_id}', { params: { path: { type_id: item.id } }, body: { active, name_en: null, name_ta: null, sort_order: null } }));
      }
      if (kind === 'breeds') {
        return unwrap(api.PATCH('/admin/master-data/breeds/{breed_id}', { params: { path: { breed_id: item.id } }, body: { active, name_en: null, name_ta: null, sort_order: null } }));
      }
      return unwrap(api.PATCH('/admin/master-data/rejection-reasons/{reason_id}', { params: { path: { reason_id: item.id } }, body: { active, text_en: null, text_ta: null, sort_order: null } }));
    },
    onSettled: () => void client.invalidateQueries({ queryKey: ['master'] }),
  });

  const [code, setCode] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [nameTa, setNameTa] = useState('');
  const [typeId, setTypeId] = useState<number | null>(null);
  const add = useMutation({
    mutationFn: async () => {
      if (kind === 'breeds') {
        return unwrap(api.POST('/admin/master-data/breeds', { body: { animal_type_id: typeId ?? types.data?.[0]?.id ?? 0, code, name_en: nameEn, name_ta: nameTa } }));
      }
      return unwrap(api.POST('/admin/master-data/rejection-reasons', { body: { code, text_en: nameEn, text_ta: nameTa } }));
    },
    onSuccess: () => {
      setCode('');
      setNameEn('');
      setNameTa('');
    },
    onSettled: () => void client.invalidateQueries({ queryKey: ['master'] }),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    add.mutate();
  }

  const tabs: [Kind, string][] = [
    ['animal-types', t.admin.masterData.animalTypes],
    ['breeds', t.admin.masterData.breeds],
    ['rejection-reasons', t.admin.masterData.reasons],
  ];
  const typeName = (id: number | null | undefined) => types.data?.find((x) => x.id === id)?.name_en ?? '';

  return (
    <>
    <div className="panel">
      <TableBar pager={pager}>
      <div role="tablist" className="tabs">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={k === kind} onClick={() => setKind(k)}>
            {label}
          </button>
        ))}
      </div>
      </TableBar>
      {toggle.isError && <ErrorNotice />}
      {current.isPending && <Loading />}
      {current.isError && <ErrorNotice onRetry={() => void current.refetch()} />}
      {current.data && (
        <Table head={[t.admin.field.code, t.admin.field.nameTa, t.admin.field.nameEn, t.admin.field.active, '']}>
          {rows.map((item) => (
            <tr key={item.id} className={item.active ? '' : 'muted'}>
              <td>
                {item.code}
                {kind === 'breeds' && <small> · {typeName(item.parent_id)}</small>}
              </td>
              <td>{item.name_ta}</td>
              <td>{item.name_en}</td>
              <td><ActiveChip active={item.active} /></td>
              <td className="row-actions">
                {canEdit && (
                  <ConfirmButton label={item.active ? t.admin.common.turnOff : t.admin.common.turnOn} disabled={toggle.isPending} onYes={() => toggle.mutate(item)} />
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </div>
      {canEdit && kind !== 'animal-types' && (
        <form className="card inline-form" onSubmit={submit}>
          {kind === 'breeds' && (
            <select aria-label={t.admin.field.animal} value={typeId ?? ''} onChange={(e) => setTypeId(Number(e.target.value))}>
              {(types.data ?? []).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name_ta} / {x.name_en}
                </option>
              ))}
            </select>
          )}
          <input aria-label={t.admin.field.code} placeholder={t.admin.field.code} required pattern="[a-z0-9_]{2,48}" value={code} onChange={(e) => setCode(e.target.value)} />
          <input aria-label={t.admin.field.nameTa} placeholder={t.admin.field.nameTa} required value={nameTa} onChange={(e) => setNameTa(e.target.value)} />
          <input aria-label={t.admin.field.nameEn} placeholder={t.admin.field.nameEn} required value={nameEn} onChange={(e) => setNameEn(e.target.value)} />
          <button type="submit" className="primary" disabled={add.isPending}>
            {t.admin.common.add}
          </button>
          {add.isError && <ErrorNotice />}
        </form>
      )}
    </>
  );
}
