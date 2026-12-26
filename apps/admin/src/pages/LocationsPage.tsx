import type { ApiComponents } from '@maatusanthai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { api, useAuth } from '../auth';
import { ActiveChip, ConfirmButton, Empty, ErrorNotice, Loading, Table, TableBar } from '../components';
import { EditNames } from '../EditNames';
import { useI18n } from '../i18n';
import { useListPages } from '../paging';
import { unwrap } from '../query';
import { SearchBox, useSearch } from '../search';

type Place = ApiComponents['schemas']['AdminPlace'];
type Hit = ApiComponents['schemas']['PlaceHit'];
type Level = Hit['level'];
const LEVELS: Level[] = ['state', 'district', 'taluk', 'village'];

/** Browse State → District → Taluk → Village, or search all of them. Super admins can rename a place or turn it off. */
export function LocationsPage() {
  const { t, language } = useI18n();
  const { staff } = useAuth();
  const client = useQueryClient();
  const search = useSearch();
  const [path, setPath] = useState<Place[]>([]);
  const level = LEVELS[Math.min(path.length, 3)] ?? 'village';
  const parent = path[path.length - 1];
  const searching = search.term.length >= 2;
  const name = (p: Place) => (language === 'ta' ? p.name_ta : p.name_en);

  const places = useQuery({
    queryKey: ['admin-locations', searching ? `search:${search.term}` : level, searching ? 0 : parent?.id],
    queryFn: async (): Promise<Hit[]> => {
      if (searching) return unwrap(api.GET('/admin/locations/search', { params: { query: { q: search.term } } }));
      const rows = await unwrap(api.GET('/admin/locations', { params: { query: { level, ...(parent ? { parent_id: parent.id } : {}) } } }));
      return rows.map((place) => ({ level, place, parents: path }));
    },
  });
  const { rows, pager } = useListPages(places.data, `${searching ? search.term : ''}|${level}|${parent?.id ?? 0}`);
  const change = useMutation({
    mutationFn: ({ hit, body }: { hit: Hit; body: { active?: boolean; name_en?: string; name_ta?: string } }) =>
      unwrap(
        api.PATCH('/admin/locations/{level}/{place_id}', {
          params: { path: { level: hit.level, place_id: hit.place.id } },
          body: { active: null, name_en: null, name_ta: null, ...body },
        }),
      ),
    onSettled: () => void client.invalidateQueries({ queryKey: ['admin-locations'] }),
  });

  /** A village opens the list of its taluk; any other place opens what is inside it. */
  function open(hit: Hit) {
    setPath(hit.level === 'village' ? hit.parents : [...hit.parents, hit.place]);
    search.set('');
  }

  return (
    <div className="panel">
      <TableBar pager={pager}>
        <SearchBox search={search} hint={t.admin.search.locations} />
        {!searching && (
          <nav className="crumbs" aria-label={t.admin.nav.locations}>
            <button type="button" onClick={() => setPath([])}>
              {t.admin.nav.locations}
            </button>
            {path.map((p, i) => (
              <button key={p.id} type="button" onClick={() => setPath(path.slice(0, i + 1))}>
                › {name(p)}
              </button>
            ))}
          </nav>
        )}
      </TableBar>
      {change.isError && <ErrorNotice />}
      {places.isPending && <Loading />}
      {places.isError && <ErrorNotice onRetry={() => void places.refetch()} />}
      {places.data?.length === 0 && <Empty>{searching ? t.admin.search.nothing : t.common.empty}</Empty>}
      {places.data && places.data.length > 0 && (
        <Table head={[t.admin.field.code, t.admin.field.nameEn, t.admin.field.nameTa, t.admin.field.active, '']}>
          {rows.map((hit) => {
            const p = hit.place;
            return (
              <tr key={`${hit.level}-${p.id}`} className={p.active ? '' : 'muted'}>
                <td>
                  {p.lgd_code}
                  {p.is_sample && <small> · {t.admin.field.sample}</small>}
                </td>
                <td>
                  {hit.level === 'village' && !searching ? (
                    p.name_en
                  ) : (
                    <button type="button" className="link" onClick={() => open(hit)}>
                      {p.name_en}
                    </button>
                  )}
                  {searching && (
                    <small className="reason">
                      {t.admin.search.levels[hit.level]}
                      {hit.parents.length > 0 && ` · ${[...hit.parents].reverse().map(name).join(', ')}`}
                    </small>
                  )}
                </td>
                <td>{p.name_ta}</td>
                <td><ActiveChip active={p.active} /></td>
                <td className="row-actions">
                  {staff?.role === 'super_admin' && (
                    <>
                      <EditNames item={p} onSave={(names) => change.mutateAsync({ hit, body: names })} />
                      <ConfirmButton label={p.active ? t.admin.common.turnOff : t.admin.common.turnOn} disabled={change.isPending} onYes={() => change.mutate({ hit, body: { active: !p.active } })} />
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </Table>
      )}
    </div>
  );
}
