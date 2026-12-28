import { config, checkConfig } from './config.js';
import { openPostgres } from './db.js';
import { makeCore } from './core.js';
import { makeShopify } from './shopify.js';
import { makeApp } from './app.js';

checkConfig();
const db = await openPostgres(config.databaseUrl);
const shopify = makeShopify();
const core = makeCore(db, shopify);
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
