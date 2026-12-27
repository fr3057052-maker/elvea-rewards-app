const express = require('express');
const router = express.Router();
const { getCustomerMetafields } = require('../services/shopifyAdmin');
const { getTierProgress } = require('../services/points');

const TIERS = {
  'Free Product': parseInt(process.env.TIER_1_POINTS || '2000', 10),
  'Free Bundle': parseInt(process.env.TIER_2_POINTS || '8000', 10),
  'Android Phone': parseInt(process.env.TIER_3_POINTS || '35000', 10)
};

// Shopify's App Proxy automatically appends ?logged_in_customer_id=... when
// the visitor is logged into their Shopify customer account. If it's blank,
// they aren't logged in yet.
router.get('/', async (req, res) => {
  const customerId = req.query.logged_in_customer_id;

  if (!customerId) {
    return res.render('not-logged-in');
  }

  const customer = await getCustomerMetafields(customerId);
  if (!customer) {
    return res.status(404).send('Customer not found.');
  }

  const progress = getTierProgress(customer.pointsBalance, TIERS);

  res.render('dashboard', {
    customer,
    tiers: TIERS,
    progress,
    storeDomain: process.env.SHOPIFY_STORE_DOMAIN
  });
});

module.exports = router;
