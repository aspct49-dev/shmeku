'use client';

import { useState, type FormEvent } from 'react';

import { api } from '@/components/client';
import { SHOP_ART, type OrderStatus, type ShopItem, type ShopOrder } from '@/lib/types';
import { Card, count, Field, Loading, Problem, useAction, useLoad, when } from './ui';

const ART_WORDS = {
  'chest-shut': 'Treasure chest, shut',
  'chest-open': 'Treasure chest, open',
  coin: 'Berry coin',
  hat: 'Straw hat',
  map: 'Treasure map',
  emblem: 'Skull emblem',
} satisfies Record<(typeof SHOP_ART)[number], string>;

/* ----------------------------------------------------------------- orders */

const TABS: (OrderStatus | 'all')[] = ['pending', 'approved', 'rejected', 'cancelled', 'all'];
const TAB_WORDS = { pending: 'Waiting', approved: 'Delivered', rejected: 'Rejected', cancelled: 'Cancelled', all: 'All' };

/** The queue: deliver an order, or turn it down with a reason the player sees. */
export function Orders() {
  const [status, setStatus] = useState<OrderStatus | 'all'>('pending');
  const { data, error, reload } = useLoad<{ orders: ShopOrder[]; counts: Record<string, number> }>(`/api/admin/shop/orders?status=${status}`);
  const action = useAction();

  const decide = (order: ShopOrder, approve: boolean) => {
    const reason = approve ? '' : window.prompt(`Why is ${order.kick}'s order turned down? They will see this, and get their Berries back.`);
    if (!approve && !reason) return;
    void action.run(() => api(`/api/admin/shop/orders/${order.id}`, approve ? { action: 'approve' } : { action: 'reject', reason })).then(reload);
  };

  return (
    <>
      <div className="adm-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={t === status} onClick={() => setStatus(t)}>
            {TAB_WORDS[t]}
            {t !== 'all' && data ? ` (${count(data.counts[t] ?? 0)})` : ''}
          </button>
        ))}
      </div>
      <Problem text={error || action.error} />
      {!data ? (
        <Loading />
      ) : data.orders.length === 0 ? (
        <p className="adm-quiet">Nothing here.</p>
      ) : (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Kick</th>
                <th>Roobet</th>
                <th>Item</th>
                <th>Berries</th>
                <th>Note</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.orders.map((o) => (
                <tr key={o.id}>
                  <td>{when(o.at)}</td>
                  <td>
                    <b>{o.kick}</b>
                  </td>
                  <td>{o.roobet ?? '–'}</td>
                  <td>{o.itemName}</td>
                  <td>{count(o.cost)}</td>
                  <td>{[o.note, o.reason && `Turned down: ${o.reason}`].filter(Boolean).join(' / ')}</td>
                  <td className="adm-row-actions">
                    {o.status === 'pending' ? (
                      <>
                        <button type="button" className="adm-btn adm-btn--go" disabled={action.busy} onClick={() => decide(o, true)}>
                          Delivered
                        </button>
                        <button type="button" className="adm-btn" disabled={action.busy} onClick={() => decide(o, false)}>
                          Reject
                        </button>
                      </>
                    ) : (
                      <span className="adm-quiet">
                        {TAB_WORDS[o.status]} by {o.decidedBy}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ items */

type Draft = { name: string; blurb: string; cost: string; stock: string; art: string; image: string; needsRoobet: boolean; hidden: boolean };

const draftOf = (item?: ShopItem): Draft => ({
  name: item?.name ?? '',
  blurb: item?.blurb ?? '',
  cost: item ? String(item.cost) : '',
  stock: item?.stock == null ? '' : String(item.stock),
  art: item?.art ?? 'chest-shut',
  image: item?.image ?? '',
  needsRoobet: item?.needsRoobet ?? false,
  hidden: item?.hidden ?? false,
});

const bodyOf = (d: Draft) => ({ ...d, cost: Number(d.cost), stock: d.stock === '' ? null : Number(d.stock) });

/** What the shop sells. A hidden item stays here but leaves the shop page. */
export function Items() {
  const { data, setData, error } = useLoad<{ items: ShopItem[] }>('/api/admin/shop/items');
  const [editing, setEditing] = useState<string | null>(null);
  const action = useAction();

  if (!data) return error ? <Problem text={error} /> : <Loading />;

  const save = async (path: string, body: unknown) => {
    const ok = await action.run(async () => setData(await api<{ items: ShopItem[] }>(path, body)));
    if (ok) setEditing(null);
    return ok;
  };

  return (
    <>
      <Problem text={action.error} />
      <Card title="Add an Item">
        <ItemForm key={data.items.length} busy={action.busy} submit="Add to the shop" onSave={(d) => save('/api/admin/shop/items', bodyOf(d))} />
      </Card>

      {data.items.map((item, i) => (
        <Card
          key={item.id}
          title={`${i + 1}. ${item.name}${item.hidden ? ' (hidden)' : ''}`}
          aside={
            <span className="adm-row-actions">
              <button type="button" className="adm-btn" disabled={action.busy || i === 0} onClick={() => swap(i, i - 1)}>
                Up
              </button>
              <button type="button" className="adm-btn" disabled={action.busy || i === data.items.length - 1} onClick={() => swap(i, i + 1)}>
                Down
              </button>
              <button type="button" className="adm-btn" onClick={() => setEditing(editing === item.id ? null : item.id)}>
                {editing === item.id ? 'Close' : 'Edit'}
              </button>
            </span>
          }
        >
          {editing === item.id ? (
            <ItemForm
              item={item}
              busy={action.busy}
              submit="Save"
              onSave={(d) => save(`/api/admin/shop/items/${item.id}`, bodyOf(d))}
              onRemove={() => window.confirm(`Remove "${item.name}" from the shop? Orders already made are kept.`) && save(`/api/admin/shop/items/${item.id}/remove`, {})}
            />
          ) : (
            <p className="adm-quiet">
              {count(item.cost)} Berries, {item.stock === null ? 'no stock limit' : `${count(item.stock)} left`}
              {item.needsRoobet ? ', needs a Roobet name' : ''}. {item.blurb}
            </p>
          )}
        </Card>
      ))}
    </>
  );

  /** Trade places with a neighbour: the two items swap their `order`. */
  function swap(a: number, b: number) {
    const [one, two] = [data!.items[a], data!.items[b]];
    void action.run(async () => {
      await api(`/api/admin/shop/items/${one.id}`, { order: two.order });
      setData(await api<{ items: ShopItem[] }>(`/api/admin/shop/items/${two.id}`, { order: one.order }));
    });
  }
}

function ItemForm({
  item,
  busy,
  submit,
  onSave,
  onRemove,
}: {
  item?: ShopItem;
  busy: boolean;
  submit: string;
  onSave: (draft: Draft) => unknown;
  onRemove?: () => unknown;
}) {
  const [d, setD] = useState<Draft>(() => draftOf(item));
  const set = (patch: Partial<Draft>) => setD((cur) => ({ ...cur, ...patch }));

  return (
    <form
      className="adm-form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void onSave(d);
      }}
    >
      <Field label="Name">
        <input value={d.name} onChange={(e) => set({ name: e.target.value })} maxLength={40} required />
      </Field>
      <Field label="Price, in Berries">
        <input inputMode="numeric" value={d.cost} onChange={(e) => set({ cost: e.target.value.replace(/\D/g, '') })} required />
      </Field>
      <Field label="Stock (empty: no limit)">
        <input inputMode="numeric" value={d.stock} onChange={(e) => set({ stock: e.target.value.replace(/\D/g, '') })} />
      </Field>
      <Field label="Picture">
        <select value={d.art} onChange={(e) => set({ art: e.target.value })}>
          {SHOP_ART.map((a) => (
            <option key={a} value={a}>
              {ART_WORDS[a]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Description" wide>
        <input value={d.blurb} onChange={(e) => set({ blurb: e.target.value })} maxLength={120} />
      </Field>
      <Field label="Or your own picture (https link; replaces the one above)" wide>
        <input value={d.image} onChange={(e) => set({ image: e.target.value })} placeholder="https://" />
      </Field>
      <label className="adm-check">
        <input type="checkbox" checked={d.needsRoobet} onChange={(e) => set({ needsRoobet: e.target.checked })} />
        Paid on Roobet: the buyer needs a Roobet name on their account
      </label>
      <label className="adm-check">
        <input type="checkbox" checked={d.hidden} onChange={(e) => set({ hidden: e.target.checked })} />
        Hidden from the shop
      </label>
      <div className="adm-form-actions">
        <button type="submit" className="adm-btn adm-btn--go" disabled={busy}>
          {submit}
        </button>
        {onRemove && (
          <button type="button" className="adm-btn adm-btn--danger" disabled={busy} onClick={() => void onRemove()}>
            Remove
          </button>
        )}
      </div>
    </form>
  );
}
