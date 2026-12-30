import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

Object.assign(process.env, { SHOP: 'elvea-test.myshopify.com', SHOPIFY_CLIENT_ID: 'id', SHOPIFY_CLIENT_SECRET: 'secret', APP_URL: 'http://localhost', STORE_URL: 'https://elvea.skin', DATABASE_URL: 'x', ADMIN_KEY: `a+b/${'k'.repeat(24)}=` });
const { openMemory } = await import('../src/db.js');
const { makeCore } = await import('../src/core.js');
const { makeApp } = await import('../src/app.js');
const { makeShopify } = await import('../src/shopify.js');

let db, core, server, url, shopDown = false;
const discounts = new Map();
const shopify = {
  createDiscount: async (code, percent) => { if (shopDown) throw new Error('Shopify down'); discounts.set(code, percent); return `gid/${code}`; },
  renameDiscount: async (id, code) => { discounts.delete(id.slice(4)); discounts.set(code, 5); },
  switchDiscount: async () => {},
  findCustomer: async (email) => (email === 'new@x.pk' ? { id: '900', name: 'New Person' } : null),
  listProducts: async () => [{ id: '1', title: 'Aura', image: null, price: 2250 }, { id: '2', title: 'Oil', image: null, price: 1420 }],
  ensureWebhooks: async () => {},
  findDiscount: async (code) => (code === 'ALI0050' ? 'gid/OLD' : null),
  listOldMembers: async () => [
    { customerId: '50', name: 'Ali', email: 'ali@x.pk', orders: 0, code: 'ALI0050', points: 400, friends: 2 },
    { customerId: '51', name: 'Noor', email: 'noor@x.pk', orders: 1, code: 'NOOR0051', points: 0, friends: 0 },
    { customerId: '52', name: 'Window Shopper', email: 'w@x.pk', orders: 0, code: 'WINDOW0052', points: 0, friends: 0 },
    { customerId: '1', name: 'Already Here', email: 'c1@x.pk', orders: 3, code: 'OLD0001', points: 100, friends: 1 },
  ],
};
const mails = []; let mailFails = null;
const mailer = { ready: true, from: 'elvea.skin@gmail.com', send: async (m) => { if (mailFails) throw mailFails; mails.push(m); } };
before(async () => {
  db = await openMemory();
  core = makeCore(db, shopify, mailer);
  await core.syncProducts();
  server = makeApp(core, shopify).listen(0);
  await new Promise((r) => server.once('listening', r));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await db.close(); });

let hook = 0;
const send = async (topic, body, secret = 'secret', id = `w${++hook}`) => {
  const raw = JSON.stringify(body);
  const res = await fetch(`${url}/webhooks`, { method: 'POST', body: raw, headers: { 'content-type': 'application/json', 'x-shopify-topic': topic, 'x-shopify-webhook-id': id, 'x-shopify-hmac-sha256': createHmac('sha256', secret).update(raw).digest('base64') } });
  await core.runEvents(); await core.runEvents();
  return res.status;
};
const order = (id, customer, code, lines = [[1, 1]], extra = {}) => ({ id, name: `#${id}`, email: `c${customer}@x.pk`, customer: { id: customer, first_name: `Name${'abcdefghij'[customer % 10]}` },
  discount_codes: code ? [{ code }] : [], line_items: lines.map(([p, q], i) => ({ id: id * 10 + i, product_id: p, quantity: q, price: '2250.00', title: 'x' })), ...extra });
const proxied = (path, customer, opts = {}, stamp = Math.floor(Date.now() / 1000)) => {
  const p = { logged_in_customer_id: customer, path_prefix: '/apps/rewards', shop: 'elvea-test.myshopify.com', timestamp: String(stamp) };
  const signature = createHmac('sha256', 'secret').update(Object.entries(p).map(([k, v]) => `${k}=${v}`).sort().join('')).digest('hex');
  return fetch(`${url}/proxy${path}?${new URLSearchParams({ ...p, signature })}`, opts);
};
const post = (body) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const me = async (c) => (await proxied('/api/me', String(c))).json();

test('a paid order makes the buyer a member with a working Shopify code', async () => {
  assert.equal(await send('orders/paid', order(101, 1)), 200);
  const p = await me(1);
  assert.equal(p.member.code_ready, true);
  assert.equal(discounts.get(p.member.code), 5);
  assert.equal(p.tiers.length, 6);
});
test('a wrong webhook signature is refused', async () => {
  assert.equal(await send('orders/paid', order(102, 2), 'wrong'), 401);
  assert.equal((await me(2)).member, null);
});
test('a friend\'s paid order gives points once, by product and quantity', async () => {
  const { code } = (await me(1)).member;
  await core.saveProduct('2', 300);
  await send('orders/paid', order(103, 3, code.toLowerCase(), [[1, 2], [2, 1]]));
  await send('orders/paid', order(103, 3, code, [[1, 2], [2, 1]]));
  const p = await me(1);
  assert.equal(p.earned, 225 * 2 + 300);
  assert.equal(p.friends, 1);
  assert.equal(p.rank, 1);
});
test('your own code earns nothing', async () => {
  const p = await me(1);
  await send('orders/paid', order(104, 1, p.member.code));
  await send('orders/paid', order(105, 77, p.member.code, [[1, 1]], { email: 'c1@x.pk' }));
  assert.equal((await me(1)).earned, p.earned);
});
test('refunds and cancellations take back the right points, once', async () => {
  await send('refunds/create', { id: 1, order_id: 103, refund_line_items: [{ line_item_id: 1030, quantity: 1 }] });
  assert.equal((await me(1)).earned, 525);
  await send('orders/cancelled', { id: 103, financial_status: 'refunded' });
  await send('refunds/create', { id: 2, order_id: 103, refund_line_items: [{ line_item_id: 1031, quantity: 1 }] });
  const p = await me(1);
  assert.equal(p.earned, 0);
  assert.equal(p.friends, 0);
});
test('a refund that arrives before the payment waits for it', async () => {
  const { code } = (await me(1)).member;
  await send('refunds/create', { id: 3, order_id: 106, refund_line_items: [{ line_item_id: 1060, quantity: 1 }] });
  await send('orders/paid', order(106, 4, code));
  assert.equal((await me(1)).earned, 0);
});
test('items removed before a COD payment are not subtracted twice', async () => {
  const { code } = (await me(1)).member;
  const o = order(107, 5, code, [[1, 2]]);
  o.line_items[0].current_quantity = 1; o.refunds = [{ id: 9 }];
  await send('orders/paid', o);
  await send('refunds/create', { id: 9, order_id: 107, refund_line_items: [{ line_item_id: 1070, quantity: 1 }] });
  assert.equal((await me(1)).earned, 225);
});
test('redeeming spends points once, and a rejection gives them back', async () => {
  const [m] = await db.query("select id from members where customer_id='1'");
  await core.adjust(m.id, 2500 - 225, 'Test');
  let p = await me(1);
  const tier = p.tiers[0];
  assert.equal(tier.can_redeem, true);
  const body = post({ tier: tier.id, phone: '0300 1234567', address: 'House 1, Rahim Yar Khan' });
  const both = await Promise.all([proxied('/api/redeem', '1', body), proxied('/api/redeem', '1', body)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 400]);
  p = await me(1);
  assert.equal(p.balance, 0); assert.equal(p.earned, 2500); assert.equal(p.tiers[0].status, 'pending');
  const [r] = (await core.overview()).redemptions;
  await core.closeRedemption(r.id, false);
  assert.equal((await me(1)).balance, 2500);
  await assert.rejects(core.closeRedemption(r.id, false));
});
test('milestone mode keeps the points and gives each prize once', async () => {
  await core.saveSettings({ discount_percent: 5, points_percent: 10, once_per_customer: true, redeem_mode: 'milestone' });
  const t = (await me(1)).tiers[0];
  await core.redeem('1', t.id, { phone: '03001234567', address: 'House 1, Rahim Yar Khan' });
  await core.closeRedemption((await core.overview()).redemptions[0].id, true);
  const p = await me(1);
  assert.equal(p.balance, 2500); assert.equal(p.tiers[0].can_redeem, false);
  await core.saveSettings({ discount_percent: 5, points_percent: 10, once_per_customer: true, redeem_mode: 'spend' });
});
test('admin assigns codes; an old code still pays its owner', async () => {
  assert.equal((await core.assign({ email: 'new@x.pk', code: 'sana5' })).code, 'SANA5');
  assert.equal(discounts.get('SANA5'), 5);
  await assert.rejects(core.assign({ email: 'c1@x.pk', code: 'SANA5' }), /kisi aur/);
  await assert.rejects(core.assign({ email: 'nobody@x.pk' }), /nahi mila/);
  await core.assign({ email: 'new@x.pk', code: 'SANAGLOW' });
  await send('orders/paid', order(110, 6, 'SANA5'));
  assert.equal((await me(900)).earned, 225);
});
test('data from the first app comes over once, and old codes still pay', async () => {
  const before = await me(1);
  assert.equal(await core.importOld(), 3);
  assert.equal(await core.importOld(), 0);
  const ali = await me(50);
  assert.deepEqual([ali.member.code, ali.balance, ali.friends, ali.member.code_ready], ['ALI0050', 400, 2, true]);
  assert.equal(discounts.has('ALI0050'), false);
  assert.equal(discounts.get('NOOR0051'), 5);
  assert.equal((await me(52)).member, null);
  const one = await me(1);
  assert.equal(one.member.code, before.member.code);
  assert.equal(one.earned, before.earned + 100);
  await send('orders/paid', order(120, 7, 'OLD0001'));
  assert.equal((await me(1)).earned, before.earned + 325);
});
test('the old proxy address still works', async () => {
  const p = { logged_in_customer_id: '1', path_prefix: '/apps/rewards', shop: 'elvea-test.myshopify.com', timestamp: String(Math.floor(Date.now() / 1000)) };
  const signature = createHmac('sha256', 'secret').update(Object.entries(p).map(([k, v]) => `${k}=${v}`).sort().join('')).digest('hex');
  assert.equal((await fetch(`${url}/apps/rewards?${new URLSearchParams({ ...p, signature })}`)).status, 200);
  assert.equal((await fetch(`${url}/apps/rewards?logged_in_customer_id=1`)).status, 401);
});
test('when Shopify is down the code is made later', async () => {
  shopDown = true;
  await send('orders/paid', order(111, 8));
  assert.equal((await me(8)).member.code_ready, false);
  shopDown = false;
  await core.runEvents();
  assert.equal((await me(8)).member.code_ready, true);
});
test('unsigned, old and logged-out requests see nothing', async () => {
  assert.equal((await fetch(`${url}/proxy/api/me?logged_in_customer_id=1`)).status, 401);
  assert.equal((await proxied('/api/me', '1', {}, 1000)).status, 401);
  assert.equal((await proxied('/api/me', '')).status, 401);
  assert.equal((await proxied('/api/redeem', '1', { method: 'POST', body: '{}', headers: { 'content-type': 'text/plain' } })).status, 415);
});
test('profile photo must be a small JPEG', async () => {
  const jpg = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0]).toString('base64')}`;
  assert.equal((await proxied('/api/profile', '1', post({ name: '{{ shop.name }}', avatar: jpg }))).status, 200);
  assert.equal((await proxied('/api/profile', '1', post({ avatar: 'data:text/html;base64,PGI+' }))).status, 400);
  assert.doesNotMatch(await (await proxied('/', '1')).text(), /shop\.name/);
});
test('admin needs the key, and the key leaves the address bar', async () => {
  assert.equal((await fetch(`${url}/admin/api/overview`)).status, 401);
  assert.equal((await fetch(`${url}/admin?key=wrong`)).status, 401);
  const res = await fetch(`${url}/admin?key=a+b/${'k'.repeat(24)}=`, { redirect: 'manual' });
  assert.equal(res.headers.get('location'), '/admin');
  const cookie = res.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(`${url}/admin/api/overview`, { headers: { cookie } })).status, 200);
  assert.equal((await fetch(`${url}/admin/api/overview`, { headers: { cookie: `${cookie}x` } })).status, 401);
});
test('the dashboard opens inside Shopify admin with Shopify\'s token only', async () => {
  const shop = 'https://elvea-test.myshopify.com', now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const jwt = (claims = {}, secret = 'secret', alg = 'HS256') => {
    const body = `${b64({ alg, typ: 'JWT' })}.${b64({ iss: `${shop}/admin`, dest: shop, aud: 'id', sub: '1', exp: now + 60, nbf: now, iat: now, ...claims })}`;
    return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
  };
  const status = async (token) => (await fetch(`${url}/admin/api/overview`, { headers: { authorization: `Bearer ${token}` } })).status;
  assert.equal(await status(jwt()), 200);
  for (const bad of [jwt({}, 'other'), jwt({ exp: now - 60 }), jwt({ nbf: now + 600 }), jwt({ aud: 'x' }), jwt({ exp: undefined }), jwt({ nbf: undefined }), jwt({}, 'secret', 'none'),
    jwt({ iss: shop }), jwt({ iss: 'https://shopify.com/authentication/1' }), jwt({ dest: 'https://evil.myshopify.com', iss: 'https://evil.myshopify.com/admin' }), `${jwt()}x`, 'a.b.c', '']) assert.equal(await status(bad), 401);
  const page = await fetch(`${url}/admin?embedded=1&host=abc&shop=elvea-test.myshopify.com`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('x-frame-options'), null);
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors https:\/\/elvea-test\.myshopify\.com https:\/\/admin\.shopify\.com$/);
  assert.match(await page.text(), /shopify-api-key" content="id"[\s\S]*app-bridge\.js[\s\S]*admin\.js/);
  const plain = await fetch(`${url}/admin`);
  assert.equal(plain.status, 401);
  assert.equal(plain.headers.get('x-frame-options'), 'DENY');
  assert.equal((await fetch(`${url}/?embedded=1&host=a`, { redirect: 'manual' })).headers.get('location'), '/admin?embedded=1&host=a');
});
test('Shopify calls use a fresh token and report refusals', async () => {
  const calls = [];
  const api = makeShopify(async (u, o) => {
    calls.push([u, o]);
    if (u.endsWith('access_token')) return Response.json({ access_token: 't', expires_in: 86399 });
    return Response.json({ data: { discountCodeBasicCreate: { codeDiscountNode: null, userErrors: [{ message: 'Code must be unique' }] } } });
  });
  await assert.rejects(api.createDiscount('A', 5, true), /unique/);
  assert.match(calls[0][1].body, /grant_type=client_credentials/);
  assert.equal(JSON.parse(calls[1][1].body).variables.d.customerGets.value.percentage, 0.05);
});

test('an order makes a member at once and sends one welcome email; points wait for the payment', async () => {
  const { code } = (await me(1)).member, before = (await me(1)).earned, count = mails.length;
  const o = order(201, 21, code, [[1, 1]], { financial_status: 'pending' });
  await send('orders/create', o);
  const p = await me(21);
  assert.equal(p.member.code_ready, true);
  assert.equal(discounts.get(p.member.code), 5);
  assert.equal((await me(1)).earned, before);
  assert.equal(mails.length, count + 1);
  const mail = mails.at(-1);
  assert.equal(mail.to, 'c21@x.pk');
  assert.ok(mail.html.includes(p.member.code) && mail.text.includes(p.member.code) && mail.html.includes('https://elvea.skin/apps/rewards'));
  await send('orders/paid', o); await send('orders/create', order(202, 21));
  assert.equal(mails.length, count + 1);
  assert.equal((await me(1)).earned, before + 225);
});
test('a failed email is tried again, a name cannot add HTML, and no email address means no email', async () => {
  const count = mails.length;
  mailFails = new Error('down');
  await send('orders/create', order(203, 22, null, [[1, 1]], { customer: { id: 22, first_name: '<b>Eve</b>' } }));
  assert.equal(mails.length, count);
  mailFails = null;
  await core.runEvents();
  assert.equal(mails.length, count + 1);
  assert.ok(!mails.at(-1).html.includes('<b>Eve'));
  await send('orders/create', order(204, 23, null, [[1, 1]], { email: '' }));
  assert.equal(mails.length, count + 1);
  assert.equal((await core.overview()).members.find((m) => m.code === undefined || m.mail_state === 'no_email').mail_state, 'no_email');
  await send('orders/create', order(205, 24, null, [[1, 1]], { cancelled_at: 'x' }));
  assert.equal((await me(24)).member, null);
});
test('a shared link carries the member photo and leads to the discount', async () => {
  const { code } = (await me(21)).member;
  const page = await proxied(`/s/${code}`, '');
  const html = await page.text();
  assert.equal(page.status, 200);
  const photo = html.match(/og:image" content="([^"]+)"/)[1];
  assert.match(photo, new RegExp(`apps&?/?.*${code}`.replace('apps&?/?.*', '.*')));
  assert.ok(html.includes(`/discount/${code}`));
  const img = await proxied(`/s/${code}.jpg`, '');
  assert.equal(img.headers.get('content-type'), 'image/jpeg');
  const bytes = Buffer.from(await img.arrayBuffer());
  assert.ok(bytes[0] === 0xff && bytes.length > 20000 && bytes.length < 600000);
  const at = bytes.indexOf(Buffer.from([0xff, 0xc0]));
  assert.deepEqual([bytes.readUInt16BE(at + 5), bytes.readUInt16BE(at + 7)], [1080, 1080]);
  assert.equal((await proxied('/s/NOPE123.jpg', '')).status, 404);
  assert.equal((await fetch(`${url}/proxy/s/${code}.jpg`)).status, 401);
  assert.equal((await proxied('/api/card.jpg', '')).status, 401);
  assert.equal((await proxied('/api/card.jpg', '21')).headers.get('content-type'), 'image/jpeg');
});
