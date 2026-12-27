const fetch = require('node-fetch');

const SHOPIFY_STORE_DOMAIN = process.env.SHOPIFY_STORE_DOMAIN;
const CLIENT_ID = process.env.SHOPIFY_CLIENT_ID;
const CLIENT_SECRET = process.env.SHOPIFY_CLIENT_SECRET;
const API_VERSION = '2024-10';

// Apps created in Shopify's Dev Dashboard don't get a permanent Admin API
// token. Instead, the app exchanges its Client ID + Client Secret for a
// token that expires roughly every 24 hours (client_credentials grant).
// This caches that token in memory and quietly fetches a new one when it's
// about to expire, so the rest of the app never has to think about it.
let cachedToken = null;
let tokenExpiresAt = 0;

async function getAccessToken() {
  if (cachedToken && Date.now() < tokenExpiresAt) {
    return cachedToken;
  }

  const res = await fetch(`https://${SHOPIFY_STORE_DOMAIN}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET
    })
  });

  const data = await res.json();
  if (!data.access_token) {
    throw new Error('Could not get a Shopify access token: ' + JSON.stringify(data));
  }

  cachedToken = data.access_token;
  // Refresh 5 minutes before it actually expires, to be safe.
  tokenExpiresAt = Date.now() + (data.expires_in - 300) * 1000;
  return cachedToken;
}

async function adminGraphQL(query, variables = {}) {
  const token = await getAccessToken();
  const res = await fetch(`https://${SHOPIFY_STORE_DOMAIN}/admin/api/${API_VERSION}/graphql.json`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': token
    },
    body: JSON.stringify({ query, variables })
  });
  const json = await res.json();
  if (json.errors) {
    console.error('Shopify Admin API error:', JSON.stringify(json.errors));
  }
  return json.data;
}

async function getCustomerMetafields(customerId) {
  const query = `
    query getCustomer($id: ID!) {
      customer(id: $id) {
        id
        firstName
        email
        metafields(first: 10, namespace: "elvea_rewards") {
          edges { node { key value } }
        }
      }
    }
  `;
  const data = await adminGraphQL(query, { id: `gid://shopify/Customer/${customerId}` });
  if (!data || !data.customer) return null;

  const metafields = {};
  data.customer.metafields.edges.forEach((e) => {
    metafields[e.node.key] = e.node.value;
  });

  return {
    id: data.customer.id,
    firstName: data.customer.firstName,
    email: data.customer.email,
    referralCode: metafields.referral_code || null,
    pointsBalance: parseInt(metafields.points_balance || '0', 10),
    referralsDelivered: parseInt(metafields.referrals_delivered || '0', 10)
  };
}

async function setCustomerMetafields(customerId, { referralCode, pointsBalance, referralsDelivered }) {
  const metafields = [];
  if (referralCode !== undefined) {
    metafields.push({ key: 'referral_code', type: 'single_line_text_field', value: referralCode });
  }
  if (pointsBalance !== undefined) {
    metafields.push({ key: 'points_balance', type: 'number_integer', value: String(pointsBalance) });
  }
  if (referralsDelivered !== undefined) {
    metafields.push({ key: 'referrals_delivered', type: 'number_integer', value: String(referralsDelivered) });
  }

  const mutation = `
    mutation setMetafields($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        metafields { id key value }
        userErrors { field message }
      }
    }
  `;
  const input = metafields.map((m) => ({
    ownerId: `gid://shopify/Customer/${customerId}`,
    namespace: 'elvea_rewards',
    key: m.key,
    type: m.type,
    value: m.value
  }));

  return adminGraphQL(mutation, { metafields: input });
}

async function findCustomerByReferralCode(code) {
  const query = `
    query findByCode($query: String!) {
      customers(first: 1, query: $query) {
        edges { node { id } }
      }
    }
  `;
  const data = await adminGraphQL(query, { query: `metafield:elvea_rewards.referral_code:${code}` });
  if (!data || !data.customers.edges.length) return null;
  return data.customers.edges[0].node.id.replace('gid://shopify/Customer/', '');
}

module.exports = {
  adminGraphQL,
  getCustomerMetafields,
  setCustomerMetafields,
  findCustomerByReferralCode
};
