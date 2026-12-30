# Elvea Rewards: setup

Yeh app aap ke apne server par chalti hai aur Shopify se judti hai. Aik baar setup karna hai. Agar yeh kaam kisi developer se karwana ho to yeh file aur zip de dein.

- Customer dashboard: `https://elvea.skin/apps/rewards`
- Admin dashboard: `APP_URL/admin?key=ADMIN_KEY`

## Purani app se update karna

Agar store par is app ka pehla version laga hai:

1. Neeche ka step 2 pehle mukammal karein. Purane server par hi chalana ho to `DATABASE_URL` aur `ADMIN_KEY` wahan add karein. `SHOPIFY_STORE_DOMAIN` ka purana naam bhi chalta hai.
2. Nayi app deploy karein. `/setup/register-webhooks` ab nahi chahiye, webhooks app khud banati hai aur purane hata deti hai.
3. Dev Dashboard mein naya version banayein: step 3 wale **scopes** aur **Protected customer data**. Release ke baad Shopify admin mein app khol kar naye scopes manzoor karein.
4. App proxy ka purana URL (`APP_URL/apps/rewards`) bhi chalta hai.
5. Admin dashboard mein **Settings > Purani app ka data layein** dabayein. Jin customers ne kuch khareeda ya points kamaye, un ke codes aur points aa jate hain. Aik se zyada baar dabane par points do baar nahi judte.

Pehla version order **bhejne** par points deta tha. Yeh version **payment** par deta hai. Jo orders update se pehle bheje gaye lekin abhi paid nahi hue, un ke points purani app de chuki hai. Unhein paid karne par points do baar ho sakte hain, is liye history dekh kar admin se theek karein.

## 1. Shopify app

1. Shopify admin mein **Settings > Apps > Develop apps > Build apps in Dev Dashboard** kholein, phir **Create app**. Agar app pehle se bani hai to wohi kholein.
2. App ki **Settings** se **Client ID** aur **Client secret** copy karein.

## 2. Server aur database, aik saath

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/fr3057052-maker/elvea-rewards-app)

1. Button dabayein aur GitHub se login karein. Render database aur server dono khud banata hai (`render.yaml`).
2. Sirf `SHOPIFY_CLIENT_ID` aur `SHOPIFY_CLIENT_SECRET` bharein. `DATABASE_URL`, `ADMIN_KEY`, `SHOP` aur app ka address khud set hote hain.
3. Kharcha dekh kar **Deploy Blueprint** (ya Apply) dabayein.
4. Server **Live** ho jaye to us ka address copy karein. Yehi neeche `APP_URL` hai.

Koi aur hosting ho to `.env.example` ke sab khaane khud bharein. Node 20.12+ aur Postgres chahiye.

## 3. Shopify app ko server se jorein

Dev Dashboard mein app > **Versions > Create version**:

1. **App URL**: `APP_URL/admin`
2. **Scopes**: `read_customers,read_orders,read_products,read_discounts,write_discounts,write_app_proxy`
3. **App proxy**: prefix `apps`, subpath `rewards`, URL `APP_URL/proxy`
4. **Webhooks API version**: `2026-10`
5. **Release**, phir app ko store par **Install** karein. App pehle se lagi ho to Shopify admin mein app khol kar naye scopes manzoor karein.
6. App ki API access settings mein **Protected customer data** on karein: customer data, name, email, phone, address. Is ke baghair orders ki khabar nahi aati.

## 4. Admin dashboard

**Asaan tareeqa:** Shopify admin mein **Apps > Elvea Rewards** kholein. Dashboard wahin khulta hai aur key nahi chahiye. Shopify ke jis staff ko is app ka access hai, woh dashboard dekh aur badal sakta hai.

**Shopify ke baghair:** Render mein **elvea-rewards-app-1 > Environment** se `ADMIN_KEY` copy karein, phir `APP_URL/admin?key=ADMIN_KEY` kholein. Yeh key password hai, kisi ko na dein.

## 5. Check karein

1. Admin dashboard kholein, phir **Settings > Connection check karein**.
2. **Product points > Shopify se products layein**.
3. Shopify mein **Settings > Customer accounts** on hon.
4. Aik test order banayein aur Shopify mein **Mark as paid** karein. Customer aik minute mein list mein aa jana chahiye.
5. Us ka code laga kar doosre account se order karein aur paid karein. Points check karein.
6. Theme editor mein **Theme settings > Elvea Rewards** on karein.

## Welcome email (Brevo)

1. [brevo.com](https://www.brevo.com) par muft account banayein. Muft plan mein 300 emails rozana hain.
2. **Senders** mein `elvea.skin@gmail.com` add kar ke verify karein.
3. **SMTP & API > API keys** se nayi key banayein.
4. Render mein **elvea-rewards-app-1 > Environment** par `BREVO_API_KEY` ke naam se key dalein aur save karein. Key kisi ko na bhejein.
5. Admin dashboard mein **Settings > Welcome email** se test email bhejein.

Key ke baghair baqi sab chalta hai. Jo members is dauran banein, un ki email 30 din tak intezar karti hai aur key lagte hi chali jati hai.

## App kaise kaam karti hai

- **Member:** order aate hi. Code usi waqt ban jata hai aur welcome email chali jati hai. Points dost ki payment confirm hone par milte hain, is liye COD order ko Shopify mein **Mark as paid** karna zaroori hai.
- **Share photo:** har member ke link (`/apps/rewards/s/CODE`) ke saath aik photo jati hai: sab products, member ki tasveer, naam aur code. Link se aane wale par discount khud lagta hai. Yeh naam aur tasveer har us shakhs ko nazar aati hai jis ke paas link ho.
- **Points:** har product ke points admin set karta hai. Khali ho to qeemat ka 10%.
- **Apna code:** apne hi order par points nahi milte. Discount phir bhi lagta hai, kyun ke Shopify isay rok nahi sakta.
- **Wapsi ya cancel:** us order ke points khud kat jate hain. Inaam bhejne se pehle dekh lein ke dost ke orders wapas to nahi aaye.
- **Rank:** kul kamaye hue points par. Inaam lene se rank nahi girta.
- **Data:** app naam, email, phone, code, points, profile photo aur inaam ka address rakhti hai. Apni privacy policy mein likhein.

## Tests

`npm install` ke baad `npm test`. Tests asli store ko nahi chhoote.
