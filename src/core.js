// The rules of Elvea Rewards. No web code here, so everything can be tested on its own.
import { createHash, randomInt } from 'node:crypto';
import { drawCard } from './card.js';
import { config } from './config.js';
import { welcome } from './mail.js';

export class UserError extends Error {}
const fail = (message) => { throw new UserError(message); };
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const cleanCode = (v) => String(v || '').trim().toUpperCase();
const whole = (v, name, min, max) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail(`${name}: ${min} se ${max} ke darmiyan poora number likhein.`);
  return n;
};
const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export const makeCore = (db, shopify, mailer = { ready: false }) => {
  const settings = async (q = db) => Object.fromEntries((await q.query('select key,value from settings')).map((r) => [r.key, r.value]));

  /* Points. "earned" decides the rank and never drops when a prize is redeemed. "balance" is what can be spent. */
  const totals = async (q, memberId) => (await q.query(
    `select coalesce(sum(points),0)::int balance, coalesce(sum(points) filter (where kind not in ('redeem','redeem_back')),0)::int earned from ledger where member_id=$1`, [memberId]))[0];
  const addPoints = (q, memberId, kind, points, extra = {}) => q.query(
    'insert into ledger(member_id,kind,points,ref,order_id,note) values($1,$2,$3,$4,$5,$6) on conflict (ref) do nothing',
    [memberId, kind, points, extra.ref ?? null, extra.orderId ?? null, extra.note ?? '']);

  /* Codes */
  const freeCode = async (q, name) => {
    const stem = (name || '').normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 6) || 'ELVEA';
    for (let i = 0; i < 20; i++) {
      const code = `${stem}${Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('')}`;
      if (!(await q.query('select 1 from codes where code=$1', [code])).length) return code;
    }
    throw new Error('Could not make a free code');
  };
  const join = async (q, { customerId, name = '', email = '', phone = '', code = '', welcome = false }) => {
    const old = (await q.query('select * from members where customer_id=$1', [customerId]))[0];
    if (old) return { member: old, isNew: false };
    const finalCode = code || await freeCode(q, name);
    const [member] = await q.query(
      `insert into members(customer_id,name,email,phone,code,mail_state) values($1,$2,$3,$4,$5,$6) on conflict (customer_id) do nothing returning *`,
      [customerId, text(name, 60), text(email, 200).toLowerCase(), text(phone, 30), finalCode, !welcome ? 'none' : email ? 'waiting' : 'no_email']);
    if (!member) return join(q, { customerId });
    await q.query('insert into codes(code,member_id) values($1,$2)', [finalCode, member.id]);
    return { member, isNew: true };
  };

  /* Makes sure the member's code is a real Shopify discount. Safe to call again after a failure. */
  const activating = new Map();
  const activateCode = (memberId) => {
    if (!activating.has(memberId)) activating.set(memberId, (async () => {
      const [m] = await db.query('select * from members where id=$1', [memberId]);
      if (!m || m.discount_id || m.blocked) return;
      const s = await settings();
      try {
        const id = await shopify.createDiscount(m.code, s.discount_percent, s.once_per_customer);
        await db.query('update members set discount_id=$2, discount_error=null where id=$1', [memberId, id]);
      } catch (e) {
        await db.query('update members set discount_error=$2 where id=$1', [memberId, String(e.message).slice(0, 300)]);
        console.error(`Code ${m.code} is not active in Shopify yet:`, e.message);
      }
    })().finally(() => activating.delete(memberId)));
    return activating.get(memberId);
  };

  /* Shopify events */
  const pointsFor = (product, s) => product?.points ?? Math.round(((product?.price || 0) * s.points_percent) / 100);
  const digits = (v) => String(v || '').replace(/\D/g, '').slice(-10);

  /* Whoever orders becomes a member straight away, with a working code and a welcome email. Points still wait for a payment. */
  const joinBuyer = async (q, order) => {
    if (!order.customer?.id || !(order.line_items || []).some((l) => l.product_id)) return null;
    const c = order.customer;
    const email = String(order.email || order.contact_email || c.email || '').toLowerCase();
    const name = [c.first_name, c.last_name].filter(Boolean).join(' ') || [order.shipping_address?.first_name, order.shipping_address?.last_name].filter(Boolean).join(' ');
    const { member, isNew } = await join(q, { customerId: String(c.id), name, email, phone: c.phone || order.phone || order.shipping_address?.phone || '', welcome: true });
    // The first order may have come without an email address, and a later one with it.
    if (!isNew && !member.email && email) await q.query("update members set email=$2, mail_state=case when mail_state='no_email' then 'waiting' else mail_state end where id=$1", [member.id, email]);
    return member.id;
  };
  const orderPlaced = async (order) => {
    if (order.cancelled_at) return;
    const id = await db.tx((q) => joinBuyer(q, order));
    if (id) await activateCode(id);
  };

  const orderPaid = async (order) => {
    const orderId = String(order.id);
    const joined = await db.tx(async (q) => {
      const fresh = await q.query('insert into orders(order_id,name) values($1,$2) on conflict do nothing returning order_id', [orderId, order.name || '']);
      if (!fresh.length) return null;
      const s = await settings(q);
      const customerId = order.customer?.id ? String(order.customer.id) : null;
      const buyerEmail = String(order.email || order.customer?.email || '').toLowerCase();
      const buyerPhone = digits(order.phone || order.customer?.phone || order.shipping_address?.phone);
      const lines = [];
      for (const l of order.line_items || []) {
        if (!l.product_id) continue;
        const id = String(l.product_id);
        const price = Math.round(Number(l.price) || 0);
        await q.query('insert into products(product_id,title,price) values($1,$2,$3) on conflict do nothing', [id, l.title || 'Product', price]);
        const [product] = await q.query('select * from products where product_id=$1', [id]);
        lines.push({ line: String(l.id), title: l.title || product.title, quantity: Number(l.current_quantity ?? l.quantity) || 0, each: product.active ? pointsFor(product, s) : 0 });
      }

      // Who referred this order? Buying with your own code earns nothing.
      let referrer = null;
      for (const d of order.discount_codes || []) {
        [referrer] = await q.query('select m.* from codes c join members m on m.id=c.member_id where c.code=$1', [cleanCode(d.code)]);
        if (referrer) break;
      }
      const own = referrer && (referrer.customer_id === customerId
        || (referrer.email && referrer.email === buyerEmail)
        || (referrer.phone && digits(referrer.phone) === buyerPhone));
      if (own || referrer?.blocked) referrer = null;
      await q.query('update orders set customer_id=$2, referrer_id=$3, code=$4, lines=$5::jsonb, old_refunds=$6::jsonb where order_id=$1',
        [orderId, customerId, referrer?.id ?? null, referrer?.code ?? null, JSON.stringify(lines), JSON.stringify((order.refunds || []).map((x) => String(x.id)))]);
      if (referrer) {
        const points = lines.reduce((sum, l) => sum + l.each * l.quantity, 0);
        if (points) await addPoints(q, referrer.id, 'referral', points, { ref: `order:${orderId}`, orderId, note: `Order ${order.name || orderId}` });
      }

      // Normally the buyer joined when the order was placed. This covers orders from before that.
      return joinBuyer(q, order);
    });
    if (joined) await activateCode(joined);
  };

  const takeBack = async (q, orderId, points, ref, note) => {
    const [order] = await q.query('select * from orders where order_id=$1 for update', [orderId]);
    if (!order?.referrer_id) return;
    const [{ left }] = await q.query(`select coalesce(sum(points),0)::int as left from ledger where order_id=$1`, [orderId]);
    const amount = Math.min(points ?? left, left);
    if (amount > 0) await addPoints(q, order.referrer_id, 'returned', -amount, { ref, orderId, note: `${note} ${order.name}` });
  };
  const NOT_YET = 'Order has not been processed yet';
  const refunded = (refund) => db.tx(async (q) => {
    const orderId = String(refund.order_id);
    const [order] = await q.query('select lines, old_refunds from orders where order_id=$1', [orderId]);
    // A refund can arrive before its payment has been processed. Failing makes the event run again later.
    if (!order) throw new Error(NOT_YET);
    // Items removed before payment were never counted.
    if (order.old_refunds.includes(String(refund.id))) return;
    let points = 0;
    for (const r of refund.refund_line_items || []) {
      const line = order.lines.find((l) => l.line === String(r.line_item_id));
      if (line) points += line.each * r.quantity;
    }
    if (points) await takeBack(q, orderId, points, `refund:${refund.id}`, 'Wapsi, order');
  });
  const cancelled = (order) => db.tx(async (q) => {
    const known = (await q.query('select 1 from orders where order_id=$1', [String(order.id)])).length;
    if (!known && ['paid', 'refunded', 'partially_refunded'].includes(order.financial_status)) throw new Error(NOT_YET);
    await takeBack(q, String(order.id), null, `cancel:${order.id}`, 'Cancel, order');
  });

  const handlers = { 'orders/create': orderPlaced, 'orders/paid': orderPaid, 'orders/cancelled': cancelled, 'refunds/create': refunded };
  const saveEvent = async (id, topic, payload) => {
    if (!handlers[topic]) return;
    await db.query('insert into events(id,topic,payload) values($1,$2,$3::jsonb) on conflict do nothing', [id, topic, JSON.stringify(payload)]);
  };
  /* Welcome emails. Each one is claimed first, so it cannot go out twice. */
  const cardVersion = (m, percent) => createHash('sha256').update([m.name, m.avatar || '', m.code, percent].join('|')).digest('hex').slice(0, 8);
  const photoUrl = (m, percent) => `${config.storeUrl}/apps/rewards/s/${encodeURIComponent(m.code)}.jpg?v=${cardVersion(m, percent)}`;
  const sendMails = async () => {
    if (!mailer.ready) return;
    const percent = (await settings()).discount_percent;
    for (let i = 0; i < 25; i++) {
      const [m] = await db.query(`update members set mail_state='sending' where id=(select id from members where mail_state='waiting' and email<>'' and discount_id is not null and not blocked
        and created_at > now() - interval '30 days' order by mail_tries, id limit 1 for update skip locked) returning *`);
      if (!m) return;
      try {
        await mailer.send({ to: m.email, name: m.name, ...welcome({ ...m, percent, photo: photoUrl(m, percent) }) });
        await db.query("update members set mail_state='sent', mail_error=null where id=$1", [m.id]);
      } catch (e) {
        const tries = m.mail_tries + (e.setup ? 0 : 1);
        await db.query('update members set mail_state=$2, mail_tries=$3, mail_error=$4 where id=$1', [m.id, tries >= 8 ? 'failed' : 'waiting', tries, String(e.message).slice(0, 300)]);
        console.error('Welcome email will be tried again:', e.message);
        return;
      }
    }
  };
  const testMail = async (to) => {
    const mail = text(to, 200).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) fail('Sahi email likhein.');
    const percent = (await settings()).discount_percent;
    const m = (await db.query('select * from members where not blocked order by (email=$1) desc, id limit 1', [mail]))[0] || { name: 'Ayesha', code: 'AYESHA5' };
    try { await mailer.send({ to: mail, name: m.name, ...welcome({ ...m, email: mail, percent, photo: photoUrl(m, percent) }) }); } catch (e) { fail(e.message); }
  };

  /* The photo and page behind a shared link */
  const cards = new Map();
  const card = async (m, percent, format, extra = {}) => {
    const key = `${format}:${cardVersion(m, percent)}:${extra.title || ''}:${extra.line || ''}`;
    if (!cards.has(key)) {
      if (cards.size >= 60) cards.delete(cards.keys().next().value);
      cards.set(key, drawCard({ name: m.name, code: m.code, avatar: m.avatar, percent, host: new URL(config.storeUrl).host, ...extra }, format).catch((e) => { cards.delete(key); throw e; }));
    }
    return cards.get(key);
  };
  const shared = async (code) => {
    const [m] = await db.query('select m.* from codes c join members m on m.id=c.member_id where c.code=$1', [cleanCode(code)]);
    if (!m || m.blocked) return null;
    const percent = (await settings()).discount_percent;
    return { name: m.name, code: m.code, percent, photo: photoUrl(m, percent), image: (format = 'wide') => card(m, percent, format) };
  };
  const ownCard = async (customerId, title, line) => {
    const [m] = await db.query('select * from members where customer_id=$1', [customerId]);
    if (!m) fail('Aap abhi Elvea Rewards ke member nahi hain.');
    return card(m, (await settings()).discount_percent, 'tall', { title: text(title, 50), line: text(line, 80) });
  };

  let working = null;
  const runEvents = () => {
    working ??= (async () => {
      const rows = await db.query('select * from events where not done and attempts < 12 order by created_at, id limit 100');
      for (const e of rows) {
        try {
          await handlers[e.topic](e.payload);
          // Order details are not needed after this, so they are not kept.
          await db.query("update events set done=true, error=null, payload='{}'::jsonb where id=$1", [e.id]);
        } catch (err) {
          await db.query('update events set attempts=attempts+1, error=$2 where id=$1', [e.id, String(err.message).slice(0, 300)]);
          console.error(`${e.topic} will be tried again:`, err.message);
        }
      }
      for (const m of await db.query('select id from members where discount_id is null and not blocked limit 20')) await activateCode(m.id);
      await sendMails();
    })().finally(() => { working = null; });
    return working;
  };

  /* Prizes */
  const tierState = async (q, member) => {
    const s = await settings(q);
    const t = await totals(q, member.id);
    const spend = s.redeem_mode === 'spend';
    const have = spend ? t.balance : t.earned;
    const open = await q.query("select tier_id, status from redemptions where member_id=$1 and status<>'rejected'", [member.id]);
    const tiers = (await q.query('select id,points,title from tiers where active order by points,id')).map((tier) => {
      const mine = open.filter((r) => r.tier_id === tier.id);
      const pending = mine.some((r) => r.status === 'pending');
      const taken = !spend && mine.length > 0;
      return { ...tier, reached: t.earned >= tier.points, can_redeem: have >= tier.points && !pending && !taken && !member.blocked, status: pending ? 'pending' : mine.length ? 'fulfilled' : null };
    });
    return { ...t, have, mode: s.redeem_mode, percent: s.discount_percent, tiers };
  };
  const redeem = (customerId, tierId, contact) => db.tx(async (q) => {
    const phone = text(contact.phone, 30), address = text(contact.address, 300);
    if (digits(phone).length < 10) fail('Sahi phone number likhein, taake hum inaam bhej sakein.');
    if (address.length < 8) fail('Poora address likhein, taake hum inaam bhej sakein.');
    // Locks the member, so two quick clicks cannot spend the same points twice.
    const [member] = await q.query('select * from members where customer_id=$1 for update', [customerId]);
    if (!member) fail('Aap abhi Elvea Rewards ke member nahi hain.');
    const state = await tierState(q, member);
    const tier = state.tiers.find((t) => t.id === Number(tierId));
    if (!tier) fail('Yeh inaam ab available nahi hai.');
    if (!tier.can_redeem) fail(tier.status === 'pending' ? 'Is inaam ki request pehle se pending hai.' : 'Is inaam ke liye points kaafi nahi hain.');
    const spent = state.mode === 'spend' ? tier.points : 0;
    const [r] = await q.query('insert into redemptions(member_id,tier_id,title,points,spent,phone,address) values($1,$2,$3,$4,$5,$6,$7) returning id',
      [member.id, tier.id, tier.title, tier.points, spent, phone, address]);
    if (spent) await addPoints(q, member.id, 'redeem', -spent, { ref: `redeem:${r.id}`, note: tier.title });
  });
  const closeRedemption = (id, ok) => db.tx(async (q) => {
    const [r] = await q.query("update redemptions set status=$2, closed_at=now() where id=$1 and status='pending' returning *", [Number(id), ok ? 'fulfilled' : 'rejected']);
    if (!r) fail('Yeh request pehle hi band ho chuki hai.');
    if (!ok && r.spent) await addPoints(q, r.member_id, 'redeem_back', r.spent, { ref: `redeem_back:${r.id}`, note: `Points wapas: ${r.title}` });
  });

  /* What a customer sees */
  const RANK = `select m.id, rank() over (order by coalesce(sum(l.points) filter (where l.kind not in ('redeem','redeem_back')),0) desc)::int as rank
    from members m left join ledger l on l.member_id=m.id where not m.blocked group by m.id`;
  const profile = async (customerId) => {
    const [member] = await db.query('select * from members where customer_id=$1', [customerId]);
    if (!member) return { member: null, percent: (await settings()).discount_percent, tiers: await db.query('select id,points,title from tiers where active order by points,id') };
    if (!member.discount_id && !member.blocked) await activateCode(member.id);
    const [fresh] = await db.query('select * from members where id=$1', [member.id]);
    const state = await tierState(db, fresh);
    const [place] = await db.query(`select rank from (${RANK}) r where id=$1`, [member.id]);
    const [{ members }] = await db.query('select count(*)::int members from members where not blocked');
    const [{ friends }] = await db.query(`select count(*)::int friends from (select order_id from ledger where member_id=$1 and order_id is not null group by order_id having sum(points)>0) x`, [member.id]);
    const history = await db.query('select kind,points,note,created_at from ledger where member_id=$1 order by id desc limit 30', [member.id]);
    return { ...state, friends: friends + fresh.old_friends, history, members, rank: place?.rank ?? null, member: { name: fresh.name, code: fresh.code, code_ready: Boolean(fresh.discount_id), avatar: fresh.avatar, blocked: fresh.blocked, card: cardVersion(fresh, state.percent) } };
  };
  const saveProfile = async (customerId, { name, avatar }) => {
    if (name !== undefined) {
      if (!text(name, 40)) fail('Naam likhein.');
      await db.query('update members set name=$2 where customer_id=$1', [customerId, text(name, 40)]);
    }
    if (avatar !== undefined) {
      if (avatar !== null) {
        const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(avatar));
        const bytes = match && Buffer.from(match[1], 'base64');
        if (!bytes || bytes.length > 150000 || bytes[0] !== 0xff || bytes[1] !== 0xd8) fail('Yeh photo save nahi ho saki. Koi aur photo chunein.');
      }
      await db.query('update members set avatar=$2 where customer_id=$1', [customerId, avatar]);
    }
  };

  /* Admin */
  const syncProducts = async () => {
    const list = await shopify.listProducts();
    await db.tx(async (q) => {
      await q.query('update products set active=false');
      for (const p of list) await q.query(
        `insert into products(product_id,title,image,price) values($1,$2,$3,$4)
         on conflict (product_id) do update set title=excluded.title, image=excluded.image, price=excluded.price, active=true`, [p.id, p.title, p.image, p.price]);
    });
    return list.length;
  };
  /* Brings codes and points over from the first version of the app. Running it again changes nothing.
     That version gave a code to everyone with an account, so only people who bought or earned points come over. */
  const importOld = async () => {
    const list = (await shopify.listOldMembers()).filter((o) => o.orders > 0 || o.points > 0);
    let count = 0;
    for (const o of list) {
      const code = cleanCode(o.code);
      const discount = await shopify.findDiscount(code);
      const id = await db.tx(async (q) => {
        const free = !(await q.query('select 1 from codes where code=$1', [code])).length;
        const { member, isNew } = await join(q, { ...o, code: free ? code : '' });
        // Someone who joined the new app first keeps the new code, and the old one still pays them.
        if (!isNew && free) await q.query('insert into codes(code,member_id) values($1,$2)', [code, member.id]);
        if (isNew && free && discount) await q.query('update members set discount_id=$2 where id=$1', [member.id, discount]);
        const added = o.points > 0
          ? (await q.query(`insert into ledger(member_id,kind,points,ref,note) values($1,'imported',$2,$3,'Purani app se') on conflict (ref) do nothing returning id`, [member.id, o.points, `import:${o.customerId}`])).length > 0
          : isNew;
        if (added) { await q.query('update members set old_friends=$2 where id=$1', [member.id, o.friends]); count += 1; }
        return member.id;
      });
      await activateCode(id);
    }
    return count;
  };
  const overview = async () => {
    const s = await settings();
    const members = await db.query(`select m.id, m.name, m.email, m.phone, m.code, m.discount_id is not null code_ready, m.discount_error, m.avatar, m.blocked, m.created_at, m.mail_state,
      coalesce(sum(l.points),0)::int balance, coalesce(sum(l.points) filter (where l.kind not in ('redeem','redeem_back')),0)::int earned,
      (count(distinct l.order_id) + m.old_friends)::int orders
      from members m left join ledger l on l.member_id=m.id group by m.id order by m.blocked, earned desc, m.id`);
    const redemptions = await db.query(`select r.*, m.name, m.email, m.code from redemptions r join members m on m.id=r.member_id order by (r.status='pending') desc, r.id desc limit 200`);
    const products = (await db.query('select * from products where active order by title')).map((p) => ({ ...p, automatic: p.points === null, value: pointsFor(p, s) }));
    const problems = await db.query('select id,topic,error,attempts,created_at from events where not done and attempts>0 and error<>$1 order by created_at desc limit 20', [NOT_YET]);
    delete s.tiers_seeded;
    return { settings: s, members, redemptions, products, tiers: await db.query('select * from tiers order by points,id'), problems,
      mail: { ready: mailer.ready, from: mailer.from, ...(await db.query(`select count(*) filter (where mail_state='sent')::int sent, count(*) filter (where mail_state in ('waiting','sending') and created_at > now() - interval '30 days')::int waiting,
        count(*) filter (where mail_state='no_email')::int no_email, max(mail_error) filter (where mail_state in ('waiting','failed')) error from members`))[0] } };
  };
  const assign = async ({ email, code }) => {
    const mail = text(email, 200).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) fail('Customer ka sahi email likhein.');
    const wanted = cleanCode(code);
    if (wanted && !/^[A-Z0-9-]{4,20}$/.test(wanted)) fail('Code mein 4 se 20 English letters, numbers ya dash hon.');
    let customerId = (await db.query('select customer_id from members where email=$1', [mail]))[0]?.customer_id;
    let found = null;
    if (!customerId) {
      found = await shopify.findCustomer(mail);
      if (!found) fail('Is email ka customer Shopify mein nahi mila. Pehle Shopify > Customers mein add karein.');
      customerId = found.id;
    }
    const [taken] = wanted ? await db.query('select m.customer_id from codes c join members m on m.id=c.member_id where c.code=$1', [wanted]) : [];
    if (taken && taken.customer_id !== customerId) fail('Yeh code kisi aur customer ke paas hai. Koi aur code likhein.');
    const { member, isNew } = await db.tx((q) => join(q, { customerId, name: found?.name, email: mail, code: wanted }));
    if (!member.email) await db.query('update members set email=$2 where id=$1', [member.id, mail]);
    if (!isNew && !wanted) {
      await activateCode(member.id);
      return { code: member.code, note: 'Is customer ke paas code pehle se tha.' };
    }
    if (!isNew && member.code !== wanted) {
      // Shopify first: if it refuses the code, nothing changes here either.
      if (member.discount_id) await shopify.renameDiscount(member.discount_id, wanted);
      await db.tx(async (q) => {
        await q.query('insert into codes(code,member_id) values($1,$2) on conflict do nothing', [wanted, member.id]);
        await q.query('update members set code=$2 where id=$1', [member.id, wanted]);
      });
    }
    await activateCode(member.id);
    const [now] = await db.query('select code, discount_id, discount_error from members where id=$1', [member.id]);
    if (!now.discount_id) fail(`Code ${now.code} save ho gaya, lekin Shopify mein discount nahi bana: ${now.discount_error}`);
    return { code: now.code };
  };
  const adjust = async (memberId, points, note) => {
    const n = whole(points, 'Points', -1000000, 1000000);
    if (!n) fail('0 ke ilawa number likhein.');
    if (!text(note, 120)) fail('Wajah likhein. Customer ko history mein nazar aayegi.');
    await addPoints(db, Number(memberId), 'adjust', n, { note: text(note, 120) });
  };
  const setBlocked = async (memberId, blocked) => {
    const [m] = await db.query('select * from members where id=$1', [Number(memberId)]);
    if (!m) fail('Member nahi mila.');
    if (m.discount_id) await shopify.switchDiscount(m.discount_id, !blocked);
    await db.query('update members set blocked=$2 where id=$1', [m.id, Boolean(blocked)]);
  };
  const saveProduct = (id, points) => db.query('update products set points=$2 where product_id=$1',
    [String(id), points === null || points === '' ? null : whole(points, 'Points', 0, 1000000)]);
  const saveTier = async ({ id, points, title, active = true }) => {
    const n = whole(points, 'Points', 1, 10000000), name = text(title, 80);
    if (!name) fail('Inaam ka naam likhein.');
    if (id) await db.query('update tiers set points=$2,title=$3,active=$4 where id=$1', [Number(id), n, name, Boolean(active)]);
    else await db.query('insert into tiers(points,title,active) values($1,$2,$3)', [n, name, Boolean(active)]);
  };
  const deleteTier = async (id) => {
    if ((await db.query("select 1 from redemptions where tier_id=$1 and status='pending'", [Number(id)])).length) fail('Is inaam ki request pending hai. Pehle usay mukammal ya reject karein.');
    await db.query('delete from tiers where id=$1', [Number(id)]);
  };
  const saveSettings = async (v) => {
    const next = {
      discount_percent: whole(v.discount_percent, 'Discount', 1, 90),
      points_percent: whole(v.points_percent, 'Points percent', 0, 100),
      once_per_customer: Boolean(v.once_per_customer),
      redeem_mode: v.redeem_mode === 'milestone' ? 'milestone' : 'spend',
    };
    for (const [k, value] of Object.entries(next)) await db.query('update settings set value=$2::jsonb where key=$1', [k, JSON.stringify(value)]);
  };

  return { settings, shared, ownCard, testMail, sendMails, orderPlaced, orderPaid, refunded, cancelled, saveEvent, runEvents, activateCode, profile, saveProfile, redeem, closeRedemption, syncProducts, importOld, overview, assign, adjust, setBlocked, saveProduct, saveTier, deleteTier, saveSettings };
};
