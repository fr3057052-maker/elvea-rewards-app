import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

const env = process.env;
const trim = (v) => (v || '').trim().replace(/\/+$/, '');

export const config = {
  // SHOPIFY_STORE_DOMAIN is the name the first version of this app used.
  shop: trim(env.SHOP || env.SHOPIFY_STORE_DOMAIN).replace(/^https?:\/\//, ''),
  clientId: trim(env.SHOPIFY_CLIENT_ID),
  clientSecret: (env.SHOPIFY_CLIENT_SECRET || '').trim(),
  appUrl: trim(env.APP_URL || env.RENDER_EXTERNAL_URL),
  storeUrl: trim(env.STORE_URL || 'https://elvea.skin'),
  databaseUrl: (env.DATABASE_URL || '').trim(),
  adminKey: (env.ADMIN_KEY || '').trim(),
  // Optional. Without the key everything works except the welcome email.
  mailKey: (env.BREVO_API_KEY || '').trim(),
  mailFrom: (env.MAIL_FROM || 'elvea.skin@gmail.com').trim(),
  port: Number(env.PORT || 3000),
  apiVersion: '2026-10',
};

export const checkConfig = () => {
  const missing = Object.entries({
    SHOP: config.shop, SHOPIFY_CLIENT_ID: config.clientId, SHOPIFY_CLIENT_SECRET: config.clientSecret,
    APP_URL: config.appUrl, STORE_URL: config.storeUrl, DATABASE_URL: config.databaseUrl, ADMIN_KEY: config.adminKey,
  }).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) throw new Error(`Missing settings: ${missing.join(', ')}. See .env.example.`);
  if (config.adminKey.length < 24) throw new Error('ADMIN_KEY must have at least 24 characters.');
};
