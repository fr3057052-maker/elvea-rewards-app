import { config, checkConfig } from './config.js';
import { openPostgres } from './db.js';
import { makeCore } from './core.js';
import { makeShopify } from './shopify.js';
import { makeApp } from './app.js';
import { makeMailer } from './mail.js';

checkConfig();
// On the first start the database can need a moment longer than the app.
const openDb = async (tries = 12) => {
  try { return await openPostgres(config.databaseUrl); } catch (e) {
    if (tries <= 1) throw e;
    console.log('Waiting for the database:', e.message);
    await new Promise((r) => setTimeout(r, 5000));
    return openDb(tries - 1);
  }
};
const db = await openDb();
const shopify = makeShopify();
const core = makeCore(db, shopify, makeMailer());
const server = makeApp(core, shopify).listen(config.port, () => console.log(`Elvea Rewards runs on port ${config.port}`));

const connect = async () => {
  try {
    await shopify.ensureWebhooks();
    const count = await core.syncProducts();
    console.log(`Connected to ${config.shop}, ${count} products`);
  } catch (e) { console.error('Shopify is not connected yet:', e.message); }
};
connect();
const loop = setInterval(() => core.runEvents().catch((e) => console.error('Events:', e.message)), 60000);
process.on('SIGTERM', () => { clearInterval(loop); server.close(() => db.close().then(() => process.exit(0))); });
