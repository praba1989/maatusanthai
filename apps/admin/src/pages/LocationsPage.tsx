import type { ApiComponents } from '@maatusanthai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { api, useAuth } from '../auth';
import { ActiveChip, ConfirmButton, Empty, ErrorNotice, Loading, Table, TableBar } from '../components';
import { useI18n } from '../i18n';
import { useListPages } from '../paging';
import { unwrap } from '../query';

type Place = ApiComponents['schemas']['AdminPlace'];
type Level = 'state' | 'district' | 'taluk' | 'village';
const LEVELS: Level[] = ['state', 'district', 'taluk', 'village'];

/** Browse State → District → Taluk → Village. Super admins can rename a place or turn it off. */
export function LocationsPage() {
  const { t } = useI18n();
  const { staff } = useAuth();
  const client = useQueryClient();
  const [path, setPath] = useState<Place[]>([]);
  const level = LEVELS[Math.min(path.length, 3)] ?? 'village';
  const parent = path[path.length - 1];

  const places = useQuery({
    queryKey: ['admin-locations', level, parent?.id],
    queryFn: () =>
      unwrap(api.GET('/admin/locations', { params: { query: { level, ...(parent ? { parent_id: parent.id } : {}) } } })),
  });
  const { rows, pager } = useListPages(places.data, `${level}|${parent?.id ?? 0}`);
  const toggle = useMutation({
    mutationFn: (place: Place) =>
      unwrap(
        api.PATCH('/admin/locations/{level}/{place_id}', {
          params: { path: { level, place_id: place.id } },
          body: { active: !place.active, name_en: null, name_ta: null },
        }),
      ),
    onSettled: () => void client.invalidateQueries({ queryKey: ['admin-locations'] }),
  });

  return (
    <div className="panel">
      <TableBar pager={pager}>
      <nav className="crumbs" aria-label={t.admin.nav.locations}>
        <button type="button" onClick={() => setPath([])}>
          {t.admin.nav.locations}
        </button>
        {path.map((p, i) => (
          <button key={p.id} type="button" onClick={() => setPath(path.slice(0, i + 1))}>
            › {p.name_ta}
          </button>
        ))}
      </nav>
      </TableBar>
      {toggle.isError && <ErrorNotice />}
      {places.isPending && <Loading />}
      {places.isError && <ErrorNotice onRetry={() => void places.refetch()} />}
      {places.data?.length === 0 && <Empty>{t.common.empty}</Empty>}
      {places.data && places.data.length > 0 && (
        <Table head={[t.admin.field.code, t.admin.field.nameTa, t.admin.field.nameEn, t.admin.field.active, '']}>
          {rows.map((p) => (
            <tr key={p.id} className={p.active ? '' : 'muted'}>
              <td>
                {p.lgd_code}
                {p.is_sample && <small> · {t.admin.field.sample}</small>}
              </td>
              <td>
                {level === 'village' ? (
                  p.name_ta
                ) : (
                  <button type="button" className="link" onClick={() => setPath([...path, p])}>
                    {p.name_ta}
                  </button>
                )}
              </td>
              <td>{p.name_en}</td>
              <td><ActiveChip active={p.active} /></td>
              <td className="row-actions">
                {staff?.role === 'super_admin' && (
                  <ConfirmButton label={p.active ? t.admin.common.turnOff : t.admin.common.turnOn} disabled={toggle.isPending} onYes={() => toggle.mutate(p)} />
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}
