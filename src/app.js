import express from 'express';
import { createHmac, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { UserError } from './core.js';
import { adminToken, proxyParams, same, validWebhook } from './shopify.js';

const raw = (name) => readFileSync(fileURLToPath(new URL(`../public/${name}`, import.meta.url)));
const file = (name) => raw(name).toString('utf8');

export const makeApp = (core, shopify) => {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.get('/health', (req, res) => res.send('ok'));

  /* Shopify events: check the signature, store, answer fast, then work. */
  app.post('/webhooks', express.raw({ type: '*/*', limit: '5mb' }), async (req, res) => {
    if (!validWebhook(req.body, req.get('x-shopify-hmac-sha256'))) return res.sendStatus(401);
    await core.saveEvent(req.get('x-shopify-webhook-id') || randomBytes(12).toString('hex'), req.get('x-shopify-topic'), JSON.parse(req.body));
    res.sendStatus(200);
    core.runEvents().catch((e) => console.error('Events:', e.message));
  });

  /* Customer side, reached through https://store/apps/rewards */
  const proxy = express.Router();
  const query = (req) => { const i = req.originalUrl.indexOf('?'); return i < 0 ? '' : req.originalUrl.slice(i + 1); };
  proxy.use((req, res, next) => {
    const p = proxyParams(query(req));
    if (!p) return res.status(401).type('text').send('Open this page from the store.');
    req.shopper = p;
    next();
  });
  const page = file('rewards.liquid');
  const assets = { 'rewards.js': 'text/javascript', 'rewards.css': 'text/css' };
  const version = createHmac('sha256', 'v').update(file('rewards.js') + file('rewards.css')).digest('hex').slice(0, 8);
  proxy.get('/', (req, res) => {
    const prefix = /^\/[\w/-]+$/.test(req.shopper.prefix) ? req.shopper.prefix : '/apps/rewards';
    res.set('Cache-Control', 'no-store').type('application/liquid').send(page.replaceAll('__BASE__', prefix).replaceAll('__V__', version));
  });
  proxy.get('/:name', (req, res, next) => {
    if (!Object.hasOwn(assets, req.params.name)) return next();
    res.set('Cache-Control', 'public, max-age=86400').type(assets[req.params.name]).send(raw(req.params.name));
  });
  /* A shared link. Apps like WhatsApp and Facebook read the photo from here, people go on to the store with the discount applied. */
  const safe = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  proxy.get('/s/:code', async (req, res) => {
    const wantsPhoto = req.params.code.endsWith('.jpg');
    const found = await core.shared(req.params.code.replace(/\.jpg$/, ''));
    if (wantsPhoto) {
      if (!found) return res.sendStatus(404);
      return res.set('Cache-Control', 'public, max-age=3600').type('image/jpeg').send(await found.image('wide'));
    }
    if (!found) return res.redirect(`${config.storeUrl}/`);
    const go = `/discount/${encodeURIComponent(found.code)}?redirect=/`;
    const title = found.name ? `${found.name} ki taraf se ${found.percent}% extra off` : `Elvéa par ${found.percent}% extra off`;
    const about = `Elvéa Skincare par code ${found.code} lagayein.`;
    const meta = [['og:type', 'website'], ['og:site_name', 'Elvéa Skincare'], ['og:title', title], ['og:description', about], ['og:url', `${config.storeUrl}/apps/rewards/s/${encodeURIComponent(found.code)}`],
      ['og:image', found.photo], ['og:image:secure_url', found.photo], ['og:image:type', 'image/jpeg'], ['og:image:width', '1200'], ['og:image:height', '630'], ['og:image:alt', `${title}. Code ${found.code}`]]
      .map(([k, v]) => `<meta property="${k}" content="${safe(v)}">`).join('');
    res.set('Cache-Control', 'public, max-age=300').type('html').send(`<!doctype html><html lang="ur-Latn"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safe(title)}</title><meta name="description" content="${safe(about)}"><meta name="robots" content="noindex">${meta}<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${safe(found.photo)}"><script>location.replace(${JSON.stringify(go)})</script><noscript><meta http-equiv="refresh" content="0;url=${safe(go)}"></noscript></head><body style="font-family:sans-serif;text-align:center;padding:40px 20px"><p><a href="${safe(go)}">Elvéa Skincare kholein</a></p></body></html>`);
  });
  const api = express.Router();
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!req.shopper.customerId) return res.status(401).json({ error: 'Pehle apne account mein log in karein.' });
    // Only our own page can send JSON here, so another website cannot act for the customer.
    if (req.method !== 'GET' && !req.is('application/json')) return res.sendStatus(415);
    next();
  }, express.json({ limit: '300kb' }));
  api.get('/me', async (req, res) => res.json({ ...(await core.profile(req.shopper.customerId)), store: config.storeUrl }));
  api.get('/card.jpg', async (req, res) => res.type('image/jpeg').send(await core.ownCard(req.shopper.customerId, req.query.title, req.query.line)));
  api.post('/profile', async (req, res) => { await core.saveProfile(req.shopper.customerId, req.body); res.json({ ok: true }); });
  api.post('/redeem', async (req, res) => { await core.redeem(req.shopper.customerId, req.body.tier, req.body); res.json({ ok: true }); });
  proxy.use('/api', api);
  // The first version of this app was reached at /apps/rewards, so that address keeps working.
  app.use(['/proxy', '/apps/rewards'], proxy);

  /* Admin. The key in the link is swapped for a cookie, so it does not stay in the address bar. */
  const sign = (until) => `${until}.${createHmac('sha256', config.adminKey).update(`admin:${until}`).digest('hex')}`;
  const signedIn = (req) => {
    const value = (req.get('cookie') || '').match(/(?:^|;\s*)elvea_admin=([^;]+)/)?.[1] || '';
    const until = Number(value.split('.')[0]);
    return until > Date.now() && same(sign(until), value);
  };
  const tries = new Map();
  /* Inside Shopify admin the page is framed and cookies are blocked. This page holds no data: every request it makes carries Shopify's token. */
  const framed = (req) => req.query.key === undefined && (req.query.embedded === '1' || req.query.host !== undefined || req.get('sec-fetch-dest') === 'iframe');
  const framedPage = () => file('admin.html').replace('<title>', `<meta name="shopify-api-key" content="${config.clientId.replace(/[^\w-]/g, '')}">\n    <script src="https://cdn.shopify.com/shopifycloud/app-bridge.js"></script>\n    <title>`);
  app.get('/admin', (req, res, next) => {
    if (!framed(req)) return next();
    res.set({ 'Cache-Control': 'no-store',
      'Content-Security-Policy': `default-src 'none'; script-src 'self' https://cdn.shopify.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://cdn.shopify.com; connect-src 'self' https://*.shopify.com https://*.shopifysvc.com; form-action 'self'; base-uri 'none'; frame-ancestors https://${config.shop} https://admin.shopify.com` });
    res.type('html').send(framedPage());
  });
  app.get('/', (req, res) => { const i = req.originalUrl.indexOf('?'); res.redirect(`/admin${i < 0 ? '' : req.originalUrl.slice(i)}`); });
  app.get('/admin', (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: https://cdn.shopify.com; connect-src 'self'; form-action 'self'; base-uri 'none'" });
    if (req.query.key !== undefined) {
      const seen = (tries.get(req.ip) || []).filter((t) => t > Date.now() - 900000);
      if (seen.length >= 10) return res.status(429).type('text').send('Bohat zyada ghalat koshishein. 15 minute baad dobara try karein.');
      // A plus sign in a link arrives as a space.
      if (!same(String(req.query.key).replaceAll(' ', '+'), config.adminKey)) {
        tries.set(req.ip, [...seen, Date.now()]);
        return res.status(401).type('text').send('Yeh admin key sahi nahi hai.');
      }
      res.cookie('elvea_admin', sign(Date.now() + 12 * 3600 * 1000), { httpOnly: true, secure: config.appUrl.startsWith('https'), sameSite: 'lax', path: '/admin', maxAge: 12 * 3600 * 1000 });
      return res.redirect('/admin');
    }
    if (!signedIn(req)) return res.status(401).type('text').send('Admin link kholein: /admin?key=AAP_KI_KEY');
    res.type('html').send(file('admin.html'));
  });
  app.get('/admin/admin.js', (req, res) => res.type('text/javascript').send(file('admin.js')));
  app.get('/admin/admin.css', (req, res) => res.type('text/css').send(file('admin.css')));

  const admin = express.Router();
  admin.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const token = req.get('authorization');
    if (token ? !adminToken(token) : !signedIn(req)) return res.status(401).json({ error: token ? 'Shopify se tasdeeq nahi hui. Page refresh karein.' : 'Session khatam ho gaya. Admin link dobara kholein.' });
    if (req.method !== 'GET' && !req.is('application/json')) return res.sendStatus(415);
    next();
  }, express.json({ limit: '100kb' }));
  const act = (path, fn) => admin.post(path, async (req, res) => res.json({ ok: true, ...(await fn(req.body || {}, req.params)) }));
  admin.get('/overview', async (req, res) => res.json({ ...(await core.overview()), store: config.storeUrl }));
  act('/assign', (b) => core.assign(b));
  act('/members/:id/points', (b, p) => core.adjust(p.id, b.points, b.note));
  act('/members/:id/block', (b, p) => core.setBlocked(p.id, b.blocked));
  act('/redemptions/:id', (b, p) => core.closeRedemption(p.id, b.fulfilled === true));
  act('/products/:id', async (b, p) => { await core.saveProduct(p.id, b.points); });
  act('/sync', async () => ({ count: await core.syncProducts() }));
  act('/import', async () => ({ count: await core.importOld() }));
  act('/connect', async () => { await shopify.ensureWebhooks(); await core.runEvents(); });
  act('/tiers', (b) => core.saveTier(b));
  act('/tiers/:id/delete', (b, p) => core.deleteTier(p.id));
  act('/mail-test', (b) => core.testMail(b.email));
  act('/settings', (b) => core.saveSettings(b));
  app.use('/admin/api', admin);

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof UserError) return res.status(400).json({ error: err.message });
    console.error(req.method, req.path, err.message);
    if (err.status && err.status < 500) return res.status(err.status).json({ error: 'Request samajh nahi aayi.' });
    // Admins see the reason, for example a Shopify setup problem. Customers get a plain message.
    res.status(500).json({ error: req.path.startsWith('/admin') ? err.message : 'Kuch masla hua. Thori dair baad dobara koshish karein.' });
  });
  return app;
};
