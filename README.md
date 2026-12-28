# Elvea Rewards: setup

Yeh app aap ke apne server par chalti hai aur Shopify se judti hai. Aik baar setup karna hai. Agar yeh kaam kisi developer se karwana ho to yeh file aur zip de dein.

- Customer dashboard: `https://elvea.skin/apps/rewards`
- Admin dashboard: `APP_URL/admin?key=ADMIN_KEY`

## Purani app se update karna

Agar store par is app ka pehla version laga hai:

1. Neeche ke step 1 (database) aur step 4 (server ki settings) pehle mukammal karein. `DATABASE_URL`, `ADMIN_KEY` aur `APP_URL` naye hain. `SHOPIFY_STORE_DOMAIN` ka purana naam bhi chalta hai.
2. Nayi app deploy karein. `/setup/register-webhooks` ab nahi chahiye, webhooks app khud banati hai aur purane hata deti hai.
3. Dev Dashboard mein naya version banayein: step 3 wale **scopes** aur **Protected customer data**. Release ke baad Shopify admin mein app khol kar naye scopes manzoor karein.
4. App proxy ka purana URL (`APP_URL/apps/rewards`) bhi chalta hai.
5. Admin dashboard mein **Settings > Purani app ka data layein** dabayein. Jin customers ne kuch khareeda ya points kamaye, un ke codes aur points aa jate hain. Aik se zyada baar dabane par points do baar nahi judte.

Pehla version order **bhejne** par points deta tha. Yeh version **payment** par deta hai. Jo orders update se pehle bheje gaye lekin abhi paid nahi hue, un ke points purani app de chuki hai. Unhein paid karne par points do baar ho sakte hain, is liye history dekh kar admin se theek karein.

## 1. Database

Kisi bhi Postgres service (jaise Neon ya Supabase) par database banayein aur connection string copy karein. Tables app khud banati hai.

## 2. Server

1. Is folder ko GitHub ki **private** repository mein daalein.
2. Render par **New > Blueprint** se woh repository chunein. `render.yaml` baqi settings laga deta hai. Koi bhi Node 20.12+ hosting chalegi.
3. Jo address milay, jaise `https://elvea-rewards.onrender.com`, woh `APP_URL` hai.

Aisa plan lein jo sota na ho. Server band ho to Shopify order ki khabar thori der dobara bhejta hai, phir chhor deta hai.

## 3. Shopify app

1. Shopify **Dev Dashboard** kholein (`dev.shopify.com`) aur **Create app** karein. App usi organization mein ho jis mein store hai.
2. **App URL**: `APP_URL/admin`
3. **Scopes**: `read_customers,read_orders,read_products,read_discounts,write_discounts,write_app_proxy`
4. **App proxy**: prefix `apps`, subpath `rewards`, URL `APP_URL/proxy`
5. **Webhooks API version**: `2026-10`
6. Version release karein, phir app ko apne store par **install** karein.
7. App ki API access settings mein **Protected customer data** on karein: customer data, name, email, phone, address. Is ke baghair orders ki khabar nahi aati.
8. **Settings** se Client ID aur Client secret copy karein.

## 4. Server ki settings

| Naam | Kya likhna hai |
|---|---|
| `SHOP` | `aap-ka-store.myshopify.com` |
| `SHOPIFY_CLIENT_ID` | Dev Dashboard se |
| `SHOPIFY_CLIENT_SECRET` | Dev Dashboard se. Kisi ko na dein |
| `APP_URL` | Server ka address, aakhir mein `/` ke baghair |
| `STORE_URL` | `https://elvea.skin` |
| `DATABASE_URL` | Postgres connection string |
| `ADMIN_KEY` | Kam az kam 24 random characters. Yeh admin ka password hai |

Save karke server dobara chalayein.

## 5. Check karein

1. Admin dashboard kholein, phir **Settings > Connection check karein**.
2. **Product points > Shopify se products layein**.
3. Shopify mein **Settings > Customer accounts** on hon.
4. Aik test order banayein aur Shopify mein **Mark as paid** karein. Customer aik minute mein list mein aa jana chahiye.
5. Us ka code laga kar doosre account se order karein aur paid karein. Points check karein.
6. Theme editor mein **Theme settings > Elvea Rewards** on karein.

## App kaise kaam karti hai

- **Member:** order paid hote hi. COD order mein payment milne par Shopify mein **Mark as paid** karna zaroori hai. Us se pehle code aur points nahi milte.
- **Points:** har product ke points admin set karta hai. Khali ho to qeemat ka 10%.
- **Apna code:** apne hi order par points nahi milte. Discount phir bhi lagta hai, kyun ke Shopify isay rok nahi sakta.
- **Wapsi ya cancel:** us order ke points khud kat jate hain. Inaam bhejne se pehle dekh lein ke dost ke orders wapas to nahi aaye.
- **Rank:** kul kamaye hue points par. Inaam lene se rank nahi girta.
- **Data:** app naam, email, phone, code, points, profile photo aur inaam ka address rakhti hai. Apni privacy policy mein likhein.

## Tests

`npm install` ke baad `npm test`. Tests asli store ko nahi chhoote.
