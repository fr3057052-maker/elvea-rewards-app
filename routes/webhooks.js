const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const {
  getCustomerMetafields,
  setCustomerMetafields,
  findCustomerByReferralCode
} = require('../services/shopifyAdmin');
const { generateReferralCode, calculatePoints } = require('../services/points');

function verifyWebhook(req) {
  // Shopify signs every webhook delivery with the app's Client Secret
  // (the same one used to get the access token) — there's no separate
  // "webhook secret" to configure.
  if (!process.env.SHOPIFY_CLIENT_SECRET) return false;

  const hmacHeader = req.get('X-Shopify-Hmac-Sha256');
  const digest = crypto
    .createHmac('sha256', process.env.SHOPIFY_CLIENT_SECRET)
    .update(req.body)
    .digest('base64');
  return digest === hmacHeader;
}

// Register this at the "customers/create" webhook topic.
// Gives every new customer their own referral code automatically.
router.post('/customers-create', async (req, res) => {
  if (!verifyWebhook(req)) return res.status(401).send('Invalid signature');

  const customer = JSON.parse(req.body.toString('utf8'));
  const code = generateReferralCode(customer.first_name, customer.id);

  await setCustomerMetafields(customer.id, {
    referralCode: code,
    pointsBalance: 0,
    referralsDelivered: 0
  });

  res.status(200).send('ok');
});

// Register this at the "orders/fulfilled" webhook topic.
// This is where referral points actually get credited.
//
// IMPORTANT (read before relying on this in production):
// Shopify's "fulfilled" status means the order was shipped/handed to a
// courier — it is NOT the same as "delivered". For Cash on Delivery
// especially, a fulfilled order can still be refused at the doorstep.
// If you need points to reflect true delivery, pair this with your
// courier/tracking app's delivery-confirmation webhook instead of (or
// in addition to) this one.
router.post('/orders-fulfilled', async (req, res) => {
  if (!verifyWebhook(req)) return res.status(401).send('Invalid signature');

  const order = JSON.parse(req.body.toString('utf8'));
  const discountCodes = (order.discount_codes || []).map((d) => d.code);

  for (const code of discountCodes) {
    const referrerId = await findCustomerByReferralCode(code);
    if (!referrerId) continue;

    const referrer = await getCustomerMetafields(referrerId);
    if (!referrer) continue;

    const subtotal = parseFloat(order.subtotal_price || '0');
    const pointsEarned = calculatePoints(subtotal, parseInt(process.env.POINTS_PERCENT || '10', 10));

    await setCustomerMetafields(referrerId, {
      pointsBalance: referrer.pointsBalance + pointsEarned,
      referralsDelivered: referrer.referralsDelivered + 1
    });
  }

  res.status(200).send('ok');
});

module.exports = router;
