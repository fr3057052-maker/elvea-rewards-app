require('dotenv').config();
const express = require('express');
const path = require('path');

const dashboardRoute = require('./routes/dashboard');
const webhookRoutes = require('./routes/webhooks');
const setupRoutes = require('./routes/setup');

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Webhook routes need the RAW request body to verify Shopify's signature,
// so this must be mounted before any JSON body parser.
app.use('/webhooks', express.raw({ type: 'application/json' }), webhookRoutes);

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// This is the path Shopify's App Proxy will forward storefront requests to.
app.use('/apps/rewards', dashboardRoute);

// Visit once after deploying to register the two webhooks — see routes/setup.js
app.use('/setup', setupRoutes);

app.get('/', (req, res) => res.send('Elvea Rewards App is running.'));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Elvea Rewards App listening on port ${PORT}`));
