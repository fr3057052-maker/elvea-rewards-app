const main = document.getElementById('main'), tabs = document.getElementById('tabs'), toast = document.getElementById('toast');
const num = (n) => Number(n).toLocaleString('en-PK');
const day = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const inShopify = Boolean(document.querySelector('meta[name=shopify-api-key]'));
let data, tab = 'members', find = '';

// Builds elements. Customer text goes in as text, never as HTML.
const el = (tag, props = {}, ...kids) => {
  const [name, ...cls] = tag.split('.');
  const node = document.createElement(name || 'div');
  if (cls.length) node.className = cls.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k in node && k !== 'list') node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return node;
};
const say = (text, bad) => { toast.textContent = text; toast.className = bad ? 'on bad' : 'on'; clearTimeout(say.t); say.t = setTimeout(() => { toast.className = ''; }, bad ? 9000 : 4000); };
const api = async (path, body) => {
  const headers = body ? { 'Content-Type': 'application/json' } : {};
  if (inShopify) {
    if (!window.shopify?.idToken) throw new Error('Shopify se rabta nahi hua. Ad blocker band karke page refresh karein.');
    headers.Authorization = `Bearer ${await window.shopify.idToken()}`;
  }
  const res = await fetch(`/admin/api${path}`, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || 'Server se jawab nahi aaya. Dobara koshish karein.');
  return out;
};
// The browser's own confirm box does not open inside Shopify admin.
const ask = (text) => new Promise((done) => {
  const d = el('dialog', { 'aria-label': text }, el('p.ask', {}, text), el('div.pair', {},
    el('button.go', { type: 'button', onclick: () => d.close('yes') }, 'Haan'), el('button', { type: 'button', onclick: () => d.close('no') }, 'Nahi')));
  d.addEventListener('close', () => { d.remove(); done(d.returnValue === 'yes'); });
  document.body.append(d);
  d.showModal();
});
const run = async (button, path, body, done) => {
  if (button) button.disabled = true;
  try {
    const out = await api(path, body);
    await load();
    say(typeof done === 'function' ? done(out) : done);
    return true;
  } catch (e) { say(e.message, true); await load().catch(() => {}); return false; } finally { if (button) button.disabled = false; }
};
const table = (heads, rows, empty) => {
  // On phones each row becomes a card, so every cell carries its column name.
  for (const r of rows) [...r.cells].forEach((c, i) => { c.dataset.label = heads[i] || ''; });
  return rows.length ? el('div.scroll', {}, el('table', {}, el('thead', {}, el('tr', {}, heads.map((h) => el('th', {}, h)))), el('tbody', {}, rows))) : el('p.empty', {}, empty);
};
const td = (...k) => el('td', {}, ...k);
const field = (label, input, hint) => el('label.field', {}, el('span', {}, label), input, hint ? el('small', {}, hint) : null);
const formData = (f) => Object.fromEntries(new FormData(f));

const MAIL = { waiting: 'Welcome email intezar mein', sending: 'Welcome email ja rahi hai', sent: 'Welcome email bhej di', failed: 'Welcome email nahi gayi', no_email: 'Order ke saath email nahi aayi' };
const views = {
  members: () => {
    const all = data.members, q = find.toLowerCase();
    const place = new Map(all.filter((m) => !m.blocked).map((m, i) => [m.id, i]));
    const list = all.filter((m) => !q || `${m.name} ${m.email} ${m.code} ${m.phone}`.toLowerCase().includes(q));
    return [
      el('section', {}, el('h2', {}, 'Customer ko code dein'),
        el('form.inline', { onsubmit: (e) => { e.preventDefault(); const f = e.target; run(e.submitter, '/assign', formData(f), (o) => `${o.note || 'Code assign ho gaya:'} ${o.code}`); } },
          field('Customer ka email', el('input', { name: 'email', type: 'email', required: true })),
          field('Code', el('input', { name: 'code', maxLength: 20, placeholder: 'Khali chhorein to khud banega' })),
          el('button.go', {}, 'Assign Karein')),
        el('p.hint', {}, `Code ke saath Shopify mein ${data.settings.discount_percent}% discount bhi ban jata hai. Kisi member ka code badlein to us ka purana link kaam nahi karega.`)),
      el('section', {}, el('div.bar', {}, el('h2', {}, `Customers (${all.length})`),
        el('input', { type: 'search', placeholder: 'Naam, email ya code', 'aria-label': 'Customer dhoondein', value: find, oninput: (e) => { find = e.target.value; const at = e.target.selectionStart; draw(); const i = main.querySelector('input[type=search]'); i.focus(); i.setSelectionRange(at, at); } })),
        table(['Rank', 'Customer', 'Code', 'Kul points', 'Baqi points', 'Orders', 'Member', ''], list.map((m) => {
          const p = place.get(m.id);
          return el(`tr${m.blocked ? '.off' : ''}`, {},
            td(p === undefined ? 'Band' : m.earned > 0 && p < 3 ? el('span.medal', { title: `Rank ${p + 1}` }, ['🥇', '🥈', '🥉'][p]) : p + 1),
            td(el('div', {}, el('strong', {}, m.name || 'Naam nahi'), el('small', {}, m.email || m.phone || `Customer ${m.id}`), MAIL[m.mail_state] ? el('small', {}, MAIL[m.mail_state]) : null)),
            td(el('div', {}, el('code', {}, m.code), m.code_ready ? null : el('small.warn', { title: m.discount_error || '' }, 'Shopify mein abhi active nahi'))),
            td(num(m.earned)), td(num(m.balance)), td(num(m.orders)), td(day(m.created_at)),
            td(el('button', { type: 'button', onclick: () => editMember(m) }, 'Points / settings')));
        }), q ? 'Is naam ya code ka koi customer nahi.' : 'Abhi koi member nahi. Pehla order aate hi customer yahan aa jayega.')),
    ];
  },
  redemptions: () => {
    const open = data.redemptions.filter((r) => r.status === 'pending'), closed = data.redemptions.filter((r) => r.status !== 'pending');
    const who = (r) => td(el('div', {}, el('strong', {}, r.name || r.code), el('small', {}, r.email)));
    return [
      el('section', {}, el('h2', {}, 'Pending Redemptions'),
        table(['Inaam', 'Customer', 'Phone aur address', 'Points', 'Request', ''], open.map((r) => el('tr', {},
          td(el('strong', {}, r.title)), who(r), td(el('div', {}, r.phone, el('small', {}, r.address))), td(num(r.points)), td(day(r.created_at)),
          td(el('div.pair', {}, el('button.go', { type: 'button', onclick: async (e) => (await ask(`"${r.title}" customer ko mil gaya?`)) && run(e.target, `/redemptions/${r.id}`, { fulfilled: true }, 'Mark Fulfilled ho gaya') }, 'Mark Fulfilled'),
            el('button', { type: 'button', onclick: async (e) => (await ask(r.spent ? `Request reject karein? ${num(r.spent)} points customer ko wapas mil jayenge.` : 'Request reject karein?')) && run(e.target, `/redemptions/${r.id}`, { fulfilled: false }, 'Request reject ho gayi') }, 'Reject'))))),
        'Koi request pending nahi.')),
      el('section', {}, el('h2', {}, 'Purani requests'), table(['Inaam', 'Customer', 'Points', 'Natija', 'Tareekh'], closed.map((r) => el('tr', {}, td(r.title), who(r), td(num(r.points)), td(r.status === 'fulfilled' ? 'Fulfilled' : 'Rejected'), td(day(r.closed_at)))), 'Abhi kuch nahi.')),
    ];
  },
  products: () => [el('section', {}, el('div.bar', {}, el('h2', {}, 'Products ke points'),
    el('button', { type: 'button', onclick: (e) => run(e.target, '/sync', {}, (o) => `${o.count} products update hue`) }, 'Shopify se products layein')),
    el('p.hint', {}, `Dost aik product khareedta hai to code wale ko itne points milte hain. Khali chhorein to qeemat ka ${data.settings.points_percent}% khud lagta hai.`),
    table(['', 'Product', 'Qeemat', 'Points', ''], data.products.map((p) => {
      const input = el('input.num', { type: 'number', min: 0, value: p.automatic ? '' : p.points, placeholder: String(p.value), 'aria-label': `${p.title} ke points` });
      return el('tr', {}, td(p.image ? el('img', { src: `${p.image}${p.image.includes('?') ? '&' : '?'}width=100`, alt: '', width: 48, height: 48 }) : null), td(p.title), td(`Rs ${num(p.price)}`), td(input),
        td(el('button', { type: 'button', onclick: (e) => run(e.target, `/products/${p.product_id}`, { points: input.value }, 'Points save ho gaye') }, 'Save')));
    }), 'Products abhi nahi aaye. "Shopify se products layein" dabayein.'))],
  tiers: () => {
    const row = (t) => {
      const points = el('input.num', { type: 'number', min: 1, value: t.points || '', 'aria-label': 'Points' });
      const title = el('input', { value: t.title || '', maxLength: 80, 'aria-label': 'Inaam ka naam' });
      const active = el('input', { type: 'checkbox', checked: t.active !== false });
      return el('tr', {}, td(points), td(title), td(el('label.check', {}, active, ' Dikhayein')),
        td(el('div.pair', {}, el('button.go', { type: 'button', onclick: (e) => run(e.target, '/tiers', { id: t.id, points: points.value, title: title.value, active: active.checked }, t.id ? 'Inaam save ho gaya' : 'Naya inaam add ho gaya') }, t.id ? 'Save' : 'Add karein'),
          t.id ? el('button', { type: 'button', onclick: async (e) => (await ask(`"${t.title}" delete karein? Yeh wapas nahi aayega.`)) && run(e.target, `/tiers/${t.id}/delete`, {}, 'Inaam delete ho gaya') }, 'Delete') : null)));
    };
    return [el('section', {}, el('h2', {}, 'Points aur inaam'), table(['Points', 'Inaam', '', ''], data.tiers.map(row), 'Koi inaam nahi. Neeche se add karein.'), el('h2', {}, 'Naya inaam'), table(['Points', 'Inaam', '', ''], [row({})]))];
  },
  settings: () => {
    const s = data.settings;
    return [el('section.narrow', {}, el('h2', {}, 'Settings'),
      el('form.stack', { onsubmit: (e) => { e.preventDefault(); const f = formData(e.target); run(e.submitter, '/settings', { ...f, once_per_customer: Boolean(f.once_per_customer) }, 'Settings save ho gayin'); } },
        field('Dost ka discount (%)', el('input', { name: 'discount_percent', type: 'number', min: 1, max: 90, value: s.discount_percent, required: true }), 'Naye codes par lagta hai. Purane codes Shopify > Discounts mein badlein.'),
        field('Points, qeemat ka %', el('input', { name: 'points_percent', type: 'number', min: 0, max: 100, value: s.points_percent, required: true }), 'Un products par lagta hai jin ke points aap ne khud set nahi kiye.'),
        el('fieldset', {}, el('legend', {}, 'Inaam lene par'),
          el('label.check', {}, el('input', { type: 'radio', name: 'redeem_mode', value: 'spend', checked: s.redeem_mode === 'spend' }), ' Points kat jayein'),
          el('label.check', {}, el('input', { type: 'radio', name: 'redeem_mode', value: 'milestone', checked: s.redeem_mode === 'milestone' }), ' Points na katein, har inaam aik baar mile'),
          el('small', {}, 'Doosre option mein aik customer sab inaam le sakta hai, is liye kharcha zyada hota hai.')),
        el('label.check', {}, el('input', { type: 'checkbox', name: 'once_per_customer', checked: s.once_per_customer }), ' Har dost aik code sirf aik baar istemal kare (naye codes par)'),
        el('button.go', {}, 'Settings save karein'))),
      el('section.narrow', {}, el('h2', {}, 'Welcome email'),
        el('p', {}, data.mail.ready ? `Chalu hai. Har naye member ko order ke saath hi code ${data.mail.from} se jata hai.` : 'Abhi band hai. Brevo.com par muft account banayein, wahan apna email verify karein, phir API key Render ke Environment mein BREVO_API_KEY ke naam se dalein.'),
        el('p.hint', {}, `Bheji gayin: ${num(data.mail.sent)}. Intezar mein: ${num(data.mail.waiting)}. Baghair email ke orders: ${num(data.mail.no_email)}.`),
        data.mail.error ? el('p.warn', {}, `Aakhri masla: ${data.mail.error}`) : null,
        data.mail.ready ? el('form.inline', { onsubmit: (e) => { e.preventDefault(); run(e.submitter, '/mail-test', formData(e.target), 'Test email bhej di'); } },
          field('Test email', el('input', { name: 'email', type: 'email', required: true })), el('button.go', {}, 'Bhejein')) : null),
      el('section.narrow', {}, el('h2', {}, 'Shopify connection'), el('p', {}, 'Orders ki khabar app tak pohanchane ke liye. Setup ke baad aik baar dabayein.'),
        el('button', { type: 'button', onclick: (e) => run(e.target, '/connect', {}, 'Shopify connect hai') }, 'Connection check karein'),
        el('p.hint', {}, 'Pehli Elvea Rewards app ke codes aur points yahan laane ke liye. Aik se zyada baar dabane par points do baar nahi judte.'),
        el('button', { type: 'button', onclick: (e) => run(e.target, '/import', {}, (o) => `${o.count} customers purani app se aa gaye`) }, 'Purani app ka data layein'),
        data.problems.length ? table(['Event', 'Masla', 'Koshishein'], data.problems.map((p) => el('tr', {}, td(p.topic), td(p.error), td(p.attempts)))) : null)];
  },
};
const editMember = (m) => {
  const d = el('dialog', { 'aria-label': m.name || m.code },
    el('div.bar', {}, el('h2', {}, m.name || m.code), el('button', { type: 'button', onclick: () => d.close() }, 'Band karein')),
    el('p', {}, `Kul ${num(m.earned)} points, baqi ${num(m.balance)}`),
    el('form.stack', { onsubmit: async (e) => { e.preventDefault(); if (await run(e.submitter, `/members/${m.id}/points`, formData(e.target), 'Points update ho gaye')) d.close(); } },
      field('Points jama ya kam karein', el('input', { name: 'points', type: 'number', required: true, placeholder: '500 ya -500' })),
      field('Wajah', el('input', { name: 'note', required: true, maxLength: 120 }), 'Customer ko points ki history mein nazar aati hai.'),
      el('button.go', {}, 'Points save karein')),
    el('hr'),
    el('p', {}, m.blocked ? 'Yeh code band hai.' : 'Ghalat istemal ho to code band karein. Discount bhi ruk jayega.'),
    el('button', { type: 'button', onclick: async (e) => { if (await run(e.target, `/members/${m.id}/block`, { blocked: !m.blocked }, m.blocked ? 'Code chalu ho gaya' : 'Code band ho gaya')) d.close(); } }, m.blocked ? 'Code chalu karein' : 'Code band karein'));
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
};
const draw = () => {
  const waiting = data.redemptions.filter((r) => r.status === 'pending').length;
  tabs.replaceChildren(...[['members', 'Customers'], ['redemptions', `Pending Redemptions${waiting ? ` (${waiting})` : ''}`], ['products', 'Product points'], ['tiers', 'Inaam'], ['settings', 'Settings']]
    .map(([k, label]) => el('button', { type: 'button', 'aria-current': k === tab ? 'page' : null, onclick: () => { tab = k; draw(); } }, label)));
  main.replaceChildren(...views[tab]());
};
const load = async () => { data = await api('/overview'); draw(); };
load().catch((e) => main.replaceChildren(el('p.empty', { role: 'alert' }, e.message)));
