import { fill, formatRupees, type ApiComponents } from '@maatusanthai/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';

import { api } from '../auth';
import { ConfirmButton, Empty, ErrorNotice, Loading, StatusChip, Table, TableBar } from '../components';
import { DateFilter } from '../DateFilter';
import { rangeQuery, useDateRange } from '../dateRange';
import { useI18n } from '../i18n';
import { useListPages } from '../paging';
import { unwrap } from '../query';

type AdminProduct = ApiComponents['schemas']['AdminProductOut'];
type Patch = ApiComponents['schemas']['ProductPatch'];

const EMPTY_PATCH: Patch = {
  active: null,
  ends_at: null,
  name_en: null,
  name_ta: null,
  popular: null,
  price_paise: null,
  quantity: null,
  sort_order: null,
  starts_at: null,
};

function PlanRow({ row }: { row: AdminProduct }) {
  const { t } = useI18n();
  const client = useQueryClient();
  const p = row.product;
  const [price, setPrice] = useState(String(p.price_paise / 100));
  const [quantity, setQuantity] = useState(String(p.quantity));
  const save = useMutation({
    mutationFn: (patch: Partial<Patch>) =>
      unwrap(
        api.PATCH('/admin/products/{product_id}', {
          params: { path: { product_id: p.id } },
          body: { ...EMPTY_PATCH, ...patch },
        }),
      ),
    onSettled: () => void client.invalidateQueries({ queryKey: ['admin-products'] }),
  });
  return (
    <tr className={row.active ? '' : 'muted'}>
      <td>
        {p.name_ta} / {p.name_en}
        {p.is_free && <small> · {t.admin.plans.free}</small>}
        {p.play_product_id && <small> · {p.play_product_id}</small>}
      </td>
      <td>
        <input
          aria-label={t.admin.plans.price}
          type="number"
          min={0}
          disabled={p.is_free}
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
        {Number(price) * 100 !== p.price_paise && <p role="alert">{t.admin.plans.playPriceFirst}</p>}
      </td>
      <td>
        <input
          aria-label={t.admin.plans.quantity}
          type="number"
          min={0}
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
        />
      </td>
      <td>{row.sold}</td>
      <td className="row-actions">
        <ConfirmButton
          label={t.admin.common.save}
          className="primary"
          disabled={save.isPending || price === '' || quantity === ''}
          onYes={() => save.mutate({ price_paise: Math.round(Number(price) * 100), quantity: Number(quantity) })}
        />
        {!p.is_free && (
          <button type="button" disabled={save.isPending} onClick={() => save.mutate({ popular: !p.popular })}>
            {t.admin.plans.popular}: {p.popular ? t.admin.common.yes : t.admin.common.no}
          </button>
        )}
        <ConfirmButton label={row.active ? t.admin.common.turnOff : t.admin.common.turnOn} disabled={save.isPending} onYes={() => save.mutate({ active: !row.active })} />
        {save.isError && <ErrorNotice />}
      </td>
    </tr>
  );
}

type Audience = 'seller' | 'buyer';
const AUDIENCES: Audience[] = ['seller', 'buyer'];

/** Adds a plan to the open tab. */
function AddPlan({ audience }: { audience: Audience }) {
  const { t } = useI18n();
  const client = useQueryClient();
  const [form, setForm] = useState({ code: '', name_en: '', name_ta: '', price: '', quantity: '' });
  const add = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/admin/products', {
          body: {
            code: form.code,
            audience,
            name_en: form.name_en,
            name_ta: form.name_ta,
            price_paise: Math.round(Number(form.price) * 100),
            quantity: Number(form.quantity),
            play_product_id: form.code,
            popular: false,
            sort_order: 10,
          },
        }),
      ),
    onSuccess: () => setForm({ ...form, code: '', name_en: '', name_ta: '', price: '', quantity: '' }),
    onSettled: () => void client.invalidateQueries({ queryKey: ['admin-products'] }),
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    add.mutate();
  }
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  return (
    <form className="card inline-form" onSubmit={submit}>
      <h3>{t.admin.plans.addPlan}</h3>
      <input aria-label={t.admin.plans.playId} placeholder={t.admin.plans.playId} required pattern="[a-z0-9_]{2,40}" value={form.code} onChange={set('code')} />
      <input aria-label={t.admin.field.nameTa} placeholder={t.admin.field.nameTa} required value={form.name_ta} onChange={set('name_ta')} />
      <input aria-label={t.admin.field.nameEn} placeholder={t.admin.field.nameEn} required value={form.name_en} onChange={set('name_en')} />
      <input aria-label={t.admin.plans.price} placeholder={t.admin.plans.price} type="number" min={1} required value={form.price} onChange={set('price')} />
      <input aria-label={t.admin.plans.quantity} placeholder={t.admin.plans.quantity} type="number" min={1} required value={form.quantity} onChange={set('quantity')} />
      <button type="submit" className="primary" disabled={add.isPending}>
        {t.admin.common.add}
      </button>
      {add.isError && <ErrorNotice />}
    </form>
  );
}

export function PlansPage() {
  const { t, language } = useI18n();
  const [audience, setAudience] = useState<Audience>('seller');
  const products = useQuery({ queryKey: ['admin-products'], queryFn: () => unwrap(api.GET('/admin/products')) });
  const dates = useDateRange();
  const recent = useQuery({
    queryKey: ['admin-orders', dates.range.start, dates.range.end],
    queryFn: () => unwrap(api.GET('/admin/orders', { params: { query: rangeQuery(dates.range) } })),
  });
  const orders = useListPages(recent.data, `${dates.range.start}|${dates.range.end}`);
  if (products.isPending) return <Loading />;
  if (products.isError) return <ErrorNotice onRetry={() => void products.refetch()} />;
  const head = [t.admin.field.name, t.admin.plans.price, t.admin.plans.quantity, t.admin.plans.sold, ''];
  const date = (iso: string) => new Date(iso).toLocaleString(language === 'ta' ? 'ta-IN' : 'en-IN', { timeZone: 'Asia/Kolkata' });
  return (
    <div>
      <section className="panel">
        <TableBar>
          <div role="tablist" className="tabs">
            {AUDIENCES.map((a) => (
              <button key={a} type="button" role="tab" aria-selected={a === audience} onClick={() => setAudience(a)}>
                {t.admin.plans[a]}
              </button>
            ))}
          </div>
        </TableBar>
        <p className="hint">{t.admin.plans.playPrice}</p>
        <Table head={head}>
          {products.data
            .filter((row) => row.product.audience === audience)
            .map((row) => (
              <PlanRow key={row.product.id} row={row} />
            ))}
        </Table>
      </section>
      <AddPlan key={audience} audience={audience} />
      <section className="panel">
      <TableBar pager={orders.pager}>
        <h2>{t.admin.plans.orders}</h2>
        <DateFilter value={dates} />
      </TableBar>
      {recent.isPending && <Loading />}
      {recent.isError && <ErrorNotice onRetry={() => void recent.refetch()} />}
      {recent.data?.length === 0 && <Empty>{t.common.empty}</Empty>}
      {recent.data && recent.data.length > 0 && (
        <Table head={['#', t.admin.field.time, t.admin.field.name, t.admin.plans.price, t.admin.field.status]}>
          {orders.rows.map((o) => (
            <tr key={o.id}>
              <td>{o.id}</td>
              <td>{date(o.created_at)}</td>
              <td>
                {o.product_code} {o.is_test && <small>· {t.admin.plans.test}</small>}
              </td>
              <td>{formatRupees(o.amount_paise)}</td>
              <td>
                <StatusChip status={o.status} />
                {o.status === 'refunded' && (
                  <small> {fill(t.admin.plans.refundNote, { recovered: o.refund_recovered, unrecovered: o.refund_unrecovered })}</small>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
      </section>
    </div>
  );
}
