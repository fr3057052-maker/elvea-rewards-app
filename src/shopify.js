import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';

export const same = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

export const validWebhook = (rawBody, header) =>
  Boolean(header) && same(createHmac('sha256', config.clientSecret).update(rawBody).digest('base64'), header);

// Shopify signs every request it forwards from /apps/rewards.
export const proxyParams = (search) => {
  const params = new URLSearchParams(search);
  const signature = params.getAll('signature');
  if (signature.length !== 1) return null;
  const joined = new Map();
  for (const [k, v] of params) if (k !== 'signature') joined.set(k, joined.has(k) ? `${joined.get(k)},${v}` : v);
  const message = [...joined].map(([k, v]) => Buffer.from(`${k}=${v}`)).sort(Buffer.compare);
  const expected = createHmac('sha256', config.clientSecret).update(Buffer.concat(message)).digest('hex');
  if (!same(expected, signature[0])) return null;
  if (params.get('shop') !== config.shop) return null;
  if (Math.abs(Date.now() / 1000 - Number(params.get('timestamp'))) > 600) return null;
  return { customerId: params.get('logged_in_customer_id') || '', prefix: params.get('path_prefix') || '/apps/rewards' };
};

// Shopify admin vouches for the staff member with a signed token that lives one minute.
// Checkout and customer pages get tokens with the same signature, so the issuer must be exactly this store's admin.
export const adminToken = (header) => {
  const jwt = /^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(header || '');
  if (!jwt || !config.clientSecret) return false;
  try {
    const part = (i) => JSON.parse(Buffer.from(jwt[i], 'base64url').toString('utf8'));
    if (part(1).alg !== 'HS256') return false;
    if (!same(createHmac('sha256', config.clientSecret).update(`${jwt[1]}.${jwt[2]}`).digest('base64url'), jwt[3])) return false;
    const claims = part(2), now = Date.now() / 1000, store = `https://${config.shop}`;
    return claims.exp > now - 10 && claims.nbf < now + 10 && claims.aud === config.clientId && claims.dest === store && claims.iss === `${store}/admin`;
  } catch { return false; }
};

export const makeShopify = (doFetch = fetch) => {
  let token = null, expires = 0;
  const getToken = async () => {
    if (token && Date.now() < expires) return token;
    const res = await doFetch(`https://${config.shop}/admin/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: config.clientId, client_secret: config.clientSecret }).toString(),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`Shopify did not give access (${res.status}). Check the client ID, the secret, and that the app is installed on ${config.shop}.`);
    const data = await res.json();
    token = data.access_token;
    expires = Date.now() + (data.expires_in - 300) * 1000;
    return token;
  };
  const gql = async (query, variables = {}, again = true) => {
    const res = await doFetch(`https://${config.shop}/admin/api/${config.apiVersion}/graphql.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': await getToken() },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 401 && again) { token = null; return gql(query, variables, false); }
    if (!res.ok) throw new Error(`Shopify answered with an error (${res.status}).`);
    const body = await res.json();
    if (body.errors) throw new Error(body.errors.map((e) => e.message).join(' '));
    return body.data;
  };
  const unwrap = (result) => {
    if (result.userErrors.length) throw new Error(result.userErrors.map((e) => e.message).join(' '));
    return result;
  };
  const money = (v) => Math.round(Number(v));

  return {
    async createDiscount(code, percent, oncePerCustomer) {
      const data = await gql(`mutation($d: DiscountCodeBasicInput!) {
        discountCodeBasicCreate(basicCodeDiscount: $d) { codeDiscountNode { id } userErrors { message } } }`, { d: {
        title: `Elvea Rewards ${code}`, code, startsAt: new Date().toISOString(),
        context: { all: 'ALL' },
        customerGets: { value: { percentage: percent / 100 }, items: { all: true } },
        appliesOncePerCustomer: oncePerCustomer,
        combinesWith: { shippingDiscounts: true, productDiscounts: true, orderDiscounts: false },
      } });
      return unwrap(data.discountCodeBasicCreate).codeDiscountNode.id;
    },
    async renameDiscount(id, code) {
      const data = await gql(`mutation($id: ID!, $d: DiscountCodeBasicInput!) {
        discountCodeBasicUpdate(id: $id, basicCodeDiscount: $d) { userErrors { message } } }`, { id, d: { code, title: `Elvea Rewards ${code}` } });
      unwrap(data.discountCodeBasicUpdate);
    },
    async switchDiscount(id, on) {
      const name = on ? 'discountCodeActivate' : 'discountCodeDeactivate';
      const data = await gql(`mutation($id: ID!) { ${name}(id: $id) { userErrors { message } } }`, { id });
      unwrap(data[name]);
    },
    async findCustomer(email) {
      const data = await gql('query($q: String!) { customers(first: 5, query: $q) { nodes { legacyResourceId displayName defaultEmailAddress { emailAddress } } } }', { q: `email:"${email.replace(/["\\]/g, '')}"` });
      const hit = data.customers.nodes.find((c) => (c.defaultEmailAddress?.emailAddress || '').toLowerCase() === email.toLowerCase());
      return hit ? { id: String(hit.legacyResourceId), name: hit.displayName || '', email } : null;
    },
    async findDiscount(code) {
      const data = await gql('query($code: String!) { codeDiscountNodeByCode(code: $code) { id } }', { code });
      return data.codeDiscountNodeByCode?.id || null;
    },
    // Codes and points that the first version of this app kept on the customer in Shopify.
    async listOldMembers() {
      const out = [];
      let after = null;
      do {
        const data = await gql(`query($after: String) { customers(first: 100, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes { legacyResourceId displayName numberOfOrders defaultEmailAddress { emailAddress }
            metafields(first: 10, namespace: "elvea_rewards") { nodes { key value } } } } }`, { after });
        for (const c of data.customers.nodes) {
          const m = Object.fromEntries(c.metafields.nodes.map((x) => [x.key, x.value]));
          if (!m.referral_code) continue;
          out.push({ customerId: String(c.legacyResourceId), name: c.displayName || '', email: c.defaultEmailAddress?.emailAddress || '', orders: Number(c.numberOfOrders) || 0,
            code: m.referral_code, points: Number(m.points_balance) || 0, friends: Number(m.referrals_delivered) || 0 });
        }
        after = data.customers.pageInfo.hasNextPage ? data.customers.pageInfo.endCursor : null;
      } while (after);
      return out;
    },
    async listProducts() {
      const out = [];
      let after = null;
      do {
        const data = await gql(`query($after: String) { products(first: 100, after: $after, query: "status:active") {
          pageInfo { hasNextPage endCursor }
          nodes { legacyResourceId title featuredMedia { preview { image { url } } } priceRangeV2 { minVariantPrice { amount } } } } }`, { after });
        for (const p of data.products.nodes) {
          out.push({ id: String(p.legacyResourceId), title: p.title, image: p.featuredMedia?.preview?.image?.url || null, price: money(p.priceRangeV2.minVariantPrice.amount) });
        }
        after = data.products.pageInfo.hasNextPage ? data.products.pageInfo.endCursor : null;
      } while (after);
      return out;
    },
    async ensureWebhooks() {
      const uri = `${config.appUrl}/webhooks`;
      const have = await gql('{ webhookSubscriptions(first: 100) { nodes { id topic uri } } }');
      // The first version of this app listened on other addresses. Those are not needed any more.
      for (const w of have.webhookSubscriptions.nodes) {
        if (w.uri.startsWith(`${uri}/`)) await gql('mutation($id: ID!) { webhookSubscriptionDelete(id: $id) { userErrors { message } } }', { id: w.id });
      }
      for (const topic of ['ORDERS_CREATE', 'ORDERS_PAID', 'ORDERS_CANCELLED', 'REFUNDS_CREATE']) {
        if (have.webhookSubscriptions.nodes.some((w) => w.topic === topic && w.uri === uri)) continue;
        const data = await gql(`mutation($topic: WebhookSubscriptionTopic!, $w: WebhookSubscriptionInput!) {
          webhookSubscriptionCreate(topic: $topic, webhookSubscription: $w) { userErrors { message } } }`, { topic, w: { uri } });
        unwrap(data.webhookSubscriptionCreate);
      }
    },
  };
};
