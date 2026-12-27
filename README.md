# Elvea Rewards App — Setup Guide (updated for Shopify's Dev Dashboard)

This is a working starter app that gives every Elvea customer their own
referral code and shows them a dashboard with:

- Their referral code
- Their points balance (1 point = Rs 1 store credit, earned at 10% of a
  referred friend's order)
- How many friends have successfully bought through their code
- Progress toward the three gift tiers (2,000 / 8,000 / 35,000 points)

It assumes customers already log in with their normal Shopify customer
account — there's no separate signup system to build or maintain.

**Honest note before you start:** this code is complete and functional, but
it needs to run on your real store with real credentials and a real server.
That part can't be done from inside a chat — you (or a developer) need to
do the steps below on Shopify's own dashboard and a hosting provider.

**Why this guide looks different from an older version:** Shopify recently
moved app creation out of the regular Shopify admin into a separate site
called the Dev Dashboard (dev.shopify.com). The steps below match that
new flow.

---

## What you'll need

- A Shopify Partner / Dev Dashboard account (free) — dev.shopify.com
- Access to your Elvea store's Admin settings
- A place to host this Node.js app — Render, Railway, or Fly.io all have
  simple free/low-cost tiers that work fine for this
- Basic comfort visiting URLs in a browser; no command line needed for
  the Shopify side of this

---

## Step 1 — Create the app in the Dev Dashboard

1. Go to **dev.shopify.com/dashboard** and log in with your Shopify account
2. Click **Apps** in the left menu, then **Create app** (top right)
3. Choose **Start from Dev Dashboard**
4. Name it "Elvea Rewards" → **Create**

## Step 2 — Create a version (this is new compared to the old flow)

1. On your app's **Versions** page, click **Create version**
2. **App URL:** since this app has no admin-embedded screen, just use the
   default: `https://shopify.dev/apps/default-app-home`
3. **Scopes:** add `read_customers`, `write_customers`, `read_orders`
4. **Webhooks API version:** pick the newest one shown
5. Click **Release**

## Step 3 — Install the app on your store

1. On your app's page, click **Install app**
2. This opens an install screen in a new tab — select your real Elvea
   store, then click **Install**

## Step 4 — Get your Client ID and Client Secret

1. Still in the Dev Dashboard, open your app → **Settings**
2. Copy the **Client ID** and **Client secret** shown there
3. These go into your `.env` (or Render's Environment tab) as
   `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET`

Unlike the old custom-app flow, there's no permanent access token to copy.
This app requests a fresh token automatically using these two values —
that's already handled in the code (`services/shopifyAdmin.js`).

## Step 5 — Deploy this app

1. `npm install`
2. Copy `.env.example` to `.env` and fill in: `SHOPIFY_STORE_DOMAIN`,
   `SHOPIFY_CLIENT_ID`, `SHOPIFY_CLIENT_SECRET`, and make up any random
   text for `SETUP_SECRET`
3. Deploy to Render/Railway/Fly (push this folder as a Git repo, connect
   it, set the same environment variables in their dashboard)
4. Note the public URL your host gives you, e.g.
   `https://elvea-rewards.onrender.com`

## Step 6 — Connect it to your storefront with an App Proxy

This is what makes `elvea.com/apps/rewards` quietly call your app behind
the scenes:

1. Back in the Dev Dashboard, your app → look for **App proxy** under its
   configuration
2. Subpath prefix: `apps`, Subpath: `rewards`
3. Proxy URL: your deployed app's URL + `/apps/rewards`
   (e.g. `https://elvea-rewards.onrender.com/apps/rewards`)

Now any logged-in customer who visits `yourstore.com/apps/rewards` will
see their dashboard.

## Step 7 — Register the two webhooks (one visit, no Shopify UI needed)

Dev Dashboard apps don't have a simple webhooks form like the old admin
flow did, so this app registers them for you. Once it's deployed with
your real environment variables, visit this once in your browser:

```
https://your-app-url/setup/register-webhooks?key=YOUR_SETUP_SECRET
```

(Replace `YOUR_SETUP_SECRET` with whatever you set in `.env`.) It should
print two lines confirming both webhooks were registered. Safe to revisit
if you ever need to re-check.

## Step 8 — Add a link on your site

Add "My Rewards" to your site's account menu or navigation, pointing to
`/apps/rewards`.

## Step 9 — Give the referral code its discount

This app tracks and rewards referrals, but the actual 5% friend discount
code still needs to exist in Shopify: create a real discount code matching
each customer's `referral_code` metafield value (this can be automated
later with a script using the Admin API's discount endpoints — ask your
developer to add this once the core flow above is tested and working).

---

## Important limitations to know about

- **COD caveat:** `orders/fulfilled` fires when an order ships, not when
  it's actually delivered. For Cash on Delivery, a refused/returned parcel
  can still trigger this webhook. If exact delivery matters, pair this
  with your courier or tracking app's delivery-confirmation event instead.
- **Points redemption:** this starter shows progress toward each tier but
  doesn't yet handle a customer *redeeming* points for a product — that
  needs a small addition (e.g. a discount code generated at each
  threshold, or manual fulfillment by your team when someone hits a tier).
- **Token expiry:** the access token this app uses now expires roughly
  every 24 hours — the code already handles refreshing it automatically,
  so you don't need to do anything, but it's worth knowing this is how
  Shopify's newer app auth works.
- **Scale:** this is a lean starting point, not a load-tested production
  system. Fine for a few hundred orders a month; a growing store should
  have a developer review error-handling, retries, and rate limits against
  Shopify's API before relying on it heavily.

## If you'd rather not build/maintain this yourself

Apps like **Social Snowball** or **Smile.io** on the Shopify App Store
already do referral codes + points + a customer dashboard out of the box,
with no code to maintain. Worth trying first if you don't have an
in-house developer — you can always move to a custom build like this one
later if you outgrow what they offer.
