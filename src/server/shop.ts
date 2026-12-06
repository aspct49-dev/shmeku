import 'server-only';

import { SHOP_ART, type OrderStatus, type ShopArt, type ShopItem, type ShopOrder } from '@/lib/types';
import { logActivity } from './activity';
import { findPlayer } from './auth';
import { adjustBerries, balanceOf } from './berries';
import { InputError, json, needPost, newId, nowSeconds, signedIn, text, whole, type Handler } from './http';
import { read, update } from './store';

/**
 * The Berry shop. Buying takes the Berries straight away and holds one item
 * from stock; the order then waits for an admin or mod. Approving marks it
 * delivered. Rejecting (with a reason the player sees), or the player
 * cancelling, gives the Berries back and returns the stock. An order is moved
 * off `pending` before any refund, so a double click cannot refund twice.
 *
 *   POST /api/shop/redeem                  { itemId, note? }      signed in
 *   POST /api/shop/orders/<id>/cancel      the player's own pending order
 *   GET  /api/admin/shop/items             every item, hidden ones too
 *   POST /api/admin/shop/items             add one
 *   POST /api/admin/shop/items/<id>        change one
 *   POST /api/admin/shop/items/<id>/remove
 *   GET  /api/admin/shop/orders?status=    pending | approved | rejected | cancelled | all
 *   POST /api/admin/shop/orders/<id>       { action: 'approve' } | { action: 'reject', reason }
 */

const ITEMS = 'shopItems';
const ORDERS = 'shopOrders';
const MAX_ORDERS = 5000;
const STATUSES: OrderStatus[] = ['pending', 'approved', 'rejected', 'cancelled'];

/** What the shop opens with. An admin changes these in the panel. */
const SEED: ShopItem[] = [
  { id: 'tip-5', name: '$5 Roobet tip', blurb: 'A $5 tip, sent to your Roobet account.', cost: 750, stock: null, art: 'coin', image: null, needsRoobet: true, hidden: false, order: 0 },
  { id: 'tip-15', name: '$15 Roobet tip', blurb: 'A $15 tip, sent to your Roobet account.', cost: 2000, stock: null, art: 'chest-shut', image: null, needsRoobet: true, hidden: false, order: 1 },
  { id: 'slot-pick', name: 'Pick the next slot', blurb: 'Shmeku plays the slot you choose, live on stream.', cost: 500, stock: null, art: 'map', image: null, needsRoobet: false, hidden: false, order: 2 },
];

const sorted = (list: ShopItem[]) => [...list].sort((a, b) => a.order - b.order);

export const allItems = async () => sorted(await read<ShopItem[]>(ITEMS, SEED));
export const visibleItems = async () => (await allItems()).filter((i) => !i.hidden);
const allOrders = () => read<ShopOrder[]>(ORDERS, []);
export const ordersOf = async (userId: string) => (await allOrders()).filter((o) => o.userId === userId).slice(0, 30);
export const pendingOrderCount = async () => (await allOrders()).filter((o) => o.status === 'pending').length;

/* ------------------------------------------------------------------ items */

function httpsImage(raw: unknown): string | null {
  const value = String(raw ?? '').trim();
  if (!value) return null;
  try {
    const u = new URL(value);
    if (u.protocol === 'https:' && value.length <= 600) return u.toString();
  } catch {
    // falls through to the error below
  }
  throw new InputError('The picture must be an https:// link.');
}

/** An item from what the admin form sent, on top of what was there. */
function itemFrom(body: Record<string, unknown>, current: ShopItem): ShopItem {
  const next = { ...current };
  if ('name' in body) next.name = text(body.name, 'Name', 40);
  if ('blurb' in body) next.blurb = text(body.blurb, 'Description', 120, false);
  if ('cost' in body) next.cost = whole(body.cost, 'Price', 1, 10_000_000);
  if ('stock' in body) next.stock = body.stock === null || body.stock === '' ? null : whole(body.stock, 'Stock', 0, 100_000);
  if ('art' in body) {
    if (!SHOP_ART.includes(body.art as ShopArt)) throw new InputError('Pick a picture from the list.');
    next.art = body.art as ShopArt;
  }
  if ('image' in body) next.image = httpsImage(body.image);
  if ('needsRoobet' in body) next.needsRoobet = Boolean(body.needsRoobet);
  if ('hidden' in body) next.hidden = Boolean(body.hidden);
  if ('order' in body) next.order = whole(body.order, 'Position', 0, 9999);
  return next;
}

/** Put one back on the shelf (a refund), if the item still exists and is counted. */
const returnStock = (itemId: string) =>
  update<ShopItem[]>(
    ITEMS,
    (list) => list.map((i) => (i.id === itemId && i.stock !== null ? { ...i, stock: i.stock + 1 } : i)),
    SEED,
  );

/* ----------------------------------------------------------------- orders */

async function redeem(ctx: Parameters<Handler>[0]) {
  const user = signedIn(ctx);
  const itemId = text(ctx.body.itemId, 'Item', 40);
  const note = text(ctx.body.note, 'Note', 140, false);
  const roobet = (await findPlayer(user.id))?.roobet ?? null;

  // Hold one from stock first: two buyers of the last one cannot both get it.
  let item: ShopItem | null = null;
  await update<ShopItem[]>(
    ITEMS,
    (list) => {
      const found = list.find((i) => i.id === itemId && !i.hidden);
      if (!found) throw new InputError('That item is no longer in the shop.', 404);
      if (found.needsRoobet && !roobet) throw new InputError('Add your Roobet username on your account page first.');
      if (found.stock !== null) {
        if (found.stock <= 0) throw new InputError('That one is sold out.', 409);
        found.stock -= 1;
      }
      item = { ...found };
      return list;
    },
    SEED,
  );
  const bought = item as unknown as ShopItem;

  let berries: number;
  try {
    berries = await adjustBerries(user.kick.username, -bought.cost, { kind: 'redeem', reason: bought.name, by: user.kick.username });
  } catch (err) {
    await returnStock(bought.id);
    if (err instanceof InputError && err.status === 409) {
      const have = await balanceOf(user.kick.username);
      throw new InputError(`That costs ${bought.cost.toLocaleString('en-US')} Berries and you have ${have.toLocaleString('en-US')}.`, 409);
    }
    throw err;
  }

  const order: ShopOrder = {
    id: newId(),
    userId: user.id,
    kick: user.kick.username,
    roobet,
    itemId: bought.id,
    itemName: bought.name,
    cost: bought.cost,
    note,
    status: 'pending',
    at: nowSeconds(),
    decidedAt: null,
    decidedBy: null,
    reason: '',
  };
  await update<ShopOrder[]>(ORDERS, (list) => [order, ...list].slice(0, MAX_ORDERS), []);
  return json(200, { order, berries });
}

/**
 * Move a pending order to `status`, then give the Berries and the stock back
 * if it was turned down or cancelled.
 */
async function close(id: string, status: Exclude<OrderStatus, 'pending'>, by: string, reason: string, ownerId?: string) {
  let order: ShopOrder | null = null;
  await update<ShopOrder[]>(
    ORDERS,
    (list) => {
      const found = list.find((o) => o.id === id && (!ownerId || o.userId === ownerId));
      if (!found) throw new InputError('That order no longer exists.', 404);
      if (found.status !== 'pending') throw new InputError(`That order was already ${found.status}.`, 409);
      found.status = status;
      found.decidedAt = nowSeconds();
      found.decidedBy = by;
      found.reason = reason;
      order = { ...found };
      return list;
    },
    [],
  );
  const closed = order as unknown as ShopOrder;
  if (status !== 'approved') {
    await adjustBerries(closed.kick, closed.cost, { kind: 'refund', reason: `${closed.itemName} (${status})`, by });
    await returnStock(closed.itemId);
  }
  return closed;
}

/* ---------------------------------------------------------------- handler */

export const handleShop: Handler = async (ctx) => {
  const { path, method, body } = ctx;

  if (path === '/api/shop/redeem') {
    needPost(ctx);
    return redeem(ctx);
  }

  let m = /^\/api\/shop\/orders\/([\w-]+)\/cancel$/.exec(path);
  if (m) {
    needPost(ctx);
    const user = signedIn(ctx);
    await close(m[1], 'cancelled', user.kick.username, '', user.id);
    return json(200, { berries: await balanceOf(user.kick.username) });
  }

  if (path === '/api/admin/shop/items') {
    if (method === 'GET') return json(200, { items: await allItems() });
    needPost(ctx);
    const items = await update<ShopItem[]>(
      ITEMS,
      (list) => {
        if (list.length >= 100) throw new InputError('The shop holds 100 items at most.');
        const blank: ShopItem = { id: newId(4), name: '', blurb: '', cost: 0, stock: null, art: 'chest-shut', image: null, needsRoobet: false, hidden: false, order: list.reduce((top, i) => Math.max(top, i.order), -1) + 1 };
        const item = itemFrom({ ...body, name: body.name, cost: body.cost }, blank);
        return [...list, item];
      },
      SEED,
    );
    logActivity(ctx.actor, `Added "${String(body.name ?? '')}" to the shop`);
    return json(200, { items: sorted(items) });
  }

  m = /^\/api\/admin\/shop\/items\/([\w-]+)(\/remove)?$/.exec(path);
  if (m) {
    needPost(ctx);
    const [, id, remove] = m;
    let name = '';
    const items = await update<ShopItem[]>(
      ITEMS,
      (list) => {
        const i = list.findIndex((it) => it.id === id);
        if (i < 0) throw new InputError('That item no longer exists.', 404);
        name = list[i].name;
        if (remove) return list.filter((_, j) => j !== i);
        list[i] = itemFrom(body, list[i]);
        return list;
      },
      SEED,
    );
    logActivity(ctx.actor, `${remove ? 'Removed' : 'Changed'} "${name}" in the shop`);
    return json(200, { items: sorted(items) });
  }

  if (path === '/api/admin/shop/orders') {
    const status = ctx.url.searchParams.get('status') ?? 'pending';
    const all = await allOrders();
    const counts = Object.fromEntries(STATUSES.map((s) => [s, all.filter((o) => o.status === s).length]));
    const orders = (status === 'all' ? all : all.filter((o) => o.status === status)).slice(0, 200);
    return json(200, { orders, counts });
  }

  m = /^\/api\/admin\/shop\/orders\/([\w-]+)$/.exec(path);
  if (m) {
    needPost(ctx);
    if (body.action !== 'approve' && body.action !== 'reject') throw new InputError('Approve or reject the order.');
    const reason = body.action === 'reject' ? text(body.reason, 'A reason the player will see', 140) : '';
    const order = await close(m[1], body.action === 'approve' ? 'approved' : 'rejected', ctx.actor, reason);
    logActivity(ctx.actor, `${body.action === 'approve' ? 'Delivered' : 'Rejected'} ${order.kick}'s order for "${order.itemName}"`);
    return json(200, { order });
  }

  return null;
};
