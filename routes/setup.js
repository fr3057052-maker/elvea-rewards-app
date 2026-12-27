const express = require('express');
const router = express.Router();
const { adminGraphQL } = require('../services/shopifyAdmin');

// Visit this once in your browser after deploying, as:
//   https://your-app-url/setup/register-webhooks?key=YOUR_SETUP_SECRET
// It registers both webhooks for you — no Shopify "webhooks" UI needed.
// Safe to visit again later; Shopify will just report it as a duplicate.
router.get('/register-webhooks', async (req, res) => {
  if (!process.env.SETUP_SECRET || req.query.key !== process.env.SETUP_SECRET) {
    return res.status(403).send('Forbidden — add ?key=YOUR_SETUP_SECRET to the URL (the one in your .env).');
  }

  const baseUrl = `${req.protocol}://${req.get('host')}`;
  const subscriptions = [
    { topic: 'CUSTOMERS_CREATE', path: '/webhooks/customers-create' },
    { topic: 'ORDERS_FULFILLED', path: '/webhooks/orders-fulfilled' }
  ];

  const results = [];

  for (const sub of subscriptions) {
    const mutation = `
      mutation createWebhook($topic: WebhookSubscriptionTopic!, $webhookSubscription: WebhookSubscriptionInput!) {
        webhookSubscriptionCreate(topic: $topic, webhookSubscription: $webhookSubscription) {
          webhookSubscription { id }
          userErrors { field message }
        }
      }
    `;

    try {
      const data = await adminGraphQL(mutation, {
        topic: sub.topic,
        webhookSubscription: {
          callbackUrl: `${baseUrl}${sub.path}`,
          format: 'JSON'
        }
      });

      const errors = data && data.webhookSubscriptionCreate && data.webhookSubscriptionCreate.userErrors;
      if (errors && errors.length) {
        results.push(`${sub.topic}: FAILED — ${errors.map((e) => e.message).join(', ')}`);
      } else {
        results.push(`${sub.topic}: registered -> ${baseUrl}${sub.path}`);
      }
    } catch (err) {
      results.push(`${sub.topic}: ERROR — ${err.message}`);
    }
  }

  res.type('text/plain').send(results.join('\n'));
});

module.exports = router;
