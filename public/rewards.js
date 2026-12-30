(() => {
  const app = document.getElementById('elvea-rewards');
  if (!app) return;
  const base = app.dataset.base;
  const num = (n) => Number(n).toLocaleString('en-PK');
  let me = null;

  // Builds elements. Text always goes in as text, never as HTML.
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
  // Reading is tried again by itself when the store or the network is busy. Sending is not, so nothing happens twice.
  const api = async (path, body, left = body ? 0 : 2) => {
    const again = async () => { await new Promise((r) => setTimeout(r, left === 2 ? 700 : 2000)); return api(path, body, left - 1); };
    let res;
    try {
      res = await fetch(`${base}/api${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    } catch { if (left) return again(); throw new Error('Internet check karein aur dobara koshish karein.'); }
    const data = await res.json().catch(() => ({}));
    if (left && (res.status === 429 || res.status >= 500 || (res.status !== 401 && !res.ok && !data.error))) return again();
    if (!res.ok) throw Object.assign(new Error(data.error || 'Kuch masla hua. Dobara koshish karein.'), { status: res.status });
    return data;
  };
  const live = el('p.er-toast', { role: 'status' });
  let hide;
  const say = (text) => { live.textContent = text; live.classList.add('is-on'); clearTimeout(hide); hide = setTimeout(() => live.classList.remove('is-on'), 3500); };
  const copy = async (text, done) => {
    try { await navigator.clipboard.writeText(text); say(done); } catch { prompt('Yahan se copy karein:', text); }
  };

  // Every shared link goes through a page that carries the member's photo. The ending changes with the photo, so apps do not show an old one.
  const link = () => `${me.store}/apps/rewards/s/${encodeURIComponent(me.member.code)}?v=${me.member.card.slice(0, 4)}`;
  const photo = () => `${base}/s/${encodeURIComponent(me.member.code)}.jpg?v=${me.member.card}`;
  const message = () => `Elvéa Skincare par mera code ${me.member.code} lagayein aur ${me.percent}% extra off paayein:`;

  /* Sharing */
  const nets = () => {
    const u = encodeURIComponent(link()), t = encodeURIComponent(message());
    return [
      ['WhatsApp', `https://wa.me/?text=${t}%20${u}`],
      ['Facebook', `https://www.facebook.com/sharer/sharer.php?u=${u}`],
      ['X', `https://twitter.com/intent/tweet?text=${t}&url=${u}`],
      ['Telegram', `https://t.me/share/url?url=${u}&text=${t}`],
    ];
  };
  const shareRow = () => el('div.er-share', {},
    el('button.er-btn', { type: 'button', onclick: (e) => sharePhoto(e.currentTarget) }, 'Photo ke saath share karein'),
    nets().map(([name, href]) => el('a.er-chip', { href, target: '_blank', rel: 'noopener' }, name)),
    el('button.er-chip', { type: 'button', onclick: () => openCard(achievements()[0]) }, 'Instagram / TikTok'));

  /* Achievements */
  const achievements = () => {
    const list = [{ title: 'Elvea Rewards Member', line: 'Main Elvéa family ka hissa hoon', done: true, how: '' }];
    for (const n of [1, 5, 25]) list.push({ title: n === 1 ? 'Pehla dost' : `${n} dost`, line: n === 1 ? 'Mere code se pehli khareedari' : `Mere code se ${n} khareedariyan`, done: me.friends >= n, how: `${Math.min(me.friends, n)} / ${n} orders` });
    for (const t of me.tiers) list.push({ title: `${num(t.points)} points`, line: `Inaam unlock: ${t.title}`, done: t.reached, how: `${num(Math.min(Math.max(me.earned, 0), t.points))} / ${num(t.points)}` });
    return list;
  };
  const loadImage = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
  const dialog = (title, ...kids) => {
    const d = el('dialog.er-dialog', { 'aria-label': title },
      el('div.er-dialog-top', {}, el('h2', {}, title), el('button.er-x', { type: 'button', 'aria-label': 'Band karein', onclick: () => d.close() }, '×')), ...kids);
    d.addEventListener('close', () => d.remove());
    app.append(d);
    d.showModal();
    return d;
  };
  // The server draws the photo: all products, the member's picture, name and code.
  const files = new Map();
  const cardFile = async (a) => {
    const at = `${me.member.card}|${a.title}`;
    if (files.has(at)) return files.get(at);
    const res = await fetch(`${base}/api/card.jpg?${new URLSearchParams({ title: a.title, line: a.line })}`).catch(() => null);
    if (!res || !res.ok) throw new Error('Photo nahi ban saki. Dobara koshish karein.');
    const file = new File([await res.blob()], 'elvea-rewards.jpg', { type: 'image/jpeg' });
    files.set(at, file);
    return file;
  };
  // On phones the photo itself goes along. Where that is not possible, the photo opens to download.
  const sharePhoto = async (button) => {
    const a = achievements()[0];
    button.disabled = true;
    try {
      const file = await cardFile(a);
      if (!(navigator.canShare && navigator.canShare({ files: [file] }))) { await openCard(a); return; }
      await navigator.share({ files: [file], text: `${message()} ${link()}` });
    } catch (e) { if (e.name === 'NotAllowedError') await openCard(a); else if (e.name !== 'AbortError') say(e.message); } finally { button.disabled = false; }
  };
  const openCard = async (a) => {
    let file;
    try { file = await cardFile(a); } catch (e) { say(e.message); return; }
    const url = URL.createObjectURL(file);
    const can = navigator.canShare && navigator.canShare({ files: [file] });
    const d = dialog('Post share karein',
      el('img.er-card-img', { src: url, alt: `${a.title}. ${a.line}. Code ${me.member.code}` }),
      el('div.er-actions', {},
        can ? el('button.er-btn', { type: 'button', onclick: () => navigator.share({ files: [file], text: `${message()} ${link()}` }).catch(() => {}) }, 'Share karein') : null,
        el(can ? 'a.er-btn.er-line' : 'a.er-btn', { href: url, download: 'elvea-rewards.jpg' }, 'Photo download karein'),
        el('button.er-btn.er-line', { type: 'button', onclick: () => copy(`${message()} ${link()}`, 'Caption copy ho gaya') }, 'Caption copy karein')),
      el('p', {}, 'Instagram ya TikTok ke liye photo download karein, phir caption paste karein.'));
    d.addEventListener('close', () => URL.revokeObjectURL(url));
  };

  /* Profile */
  const shrink = async (file) => {
    const img = await loadImage(URL.createObjectURL(file));
    if (!img) throw new Error('Yeh file photo nahi hai. JPG ya PNG chunein.');
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    const c = el('canvas', { width: 320, height: 320 });
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 320, 320);
    x.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, 320, 320);
    return c.toDataURL('image/jpeg', .82);
  };
  const face = (size) => me.member.avatar ? el(`img.er-face.${size}`, { src: me.member.avatar, alt: '' }) : el(`span.er-face.${size}`, { 'aria-hidden': 'true' }, (me.member.name || 'E')[0].toUpperCase());
  const editProfile = () => {
    let avatar;
    const err = el('p.er-error', { role: 'alert', hidden: true });
    const preview = el('div', {}, face('er-big'));
    const name = el('input', { id: 'er-name', value: me.member.name, maxLength: 40, required: true, autocomplete: 'name' });
    const pick = el('input', { id: 'er-photo', type: 'file', accept: 'image/*', onchange: async () => {
      if (!pick.files[0]) return;
      try { avatar = await shrink(pick.files[0]); preview.replaceChildren(el('img.er-face.er-big', { src: avatar, alt: 'Nayi photo' })); err.hidden = true; }
      catch (e) { err.textContent = e.message; err.hidden = false; }
    } });
    const d = dialog('Apni profile', el('form.er-form', { onsubmit: async (e) => {
      e.preventDefault();
      const b = e.submitter; b.disabled = true;
      try { await api('/profile', { name: name.value, avatar }); d.close(); await load(); say('Profile save ho gayi'); }
      catch (x) { err.textContent = x.message; err.hidden = false; b.disabled = false; }
    } }, preview,
      el('label', { htmlFor: 'er-photo' }, 'Profile photo'), pick,
      me.member.avatar ? el('button.er-link', { type: 'button', onclick: () => { avatar = null; preview.replaceChildren(el('span.er-face.er-big', {}, (name.value || 'E')[0].toUpperCase())); } }, 'Photo hataein') : null,
      el('label', { htmlFor: 'er-name' }, 'Naam'), name, err,
      el('button.er-btn', { type: 'submit' }, 'Save karein')));
  };
  const askRedeem = (t) => {
    const err = el('p.er-error', { role: 'alert', hidden: true });
    const phone = el('input', { id: 'er-phone', type: 'tel', autocomplete: 'tel', required: true });
    const address = el('textarea', { id: 'er-address', rows: 3, autocomplete: 'street-address', required: true });
    const d = dialog(t.title, el('form.er-form', { onsubmit: async (e) => {
      e.preventDefault();
      const b = e.submitter; b.disabled = true;
      try { await api('/redeem', { tier: t.id, phone: phone.value, address: address.value }); d.close(); await load(); say('Request bhej di. Hamari team aap se rabta karegi.'); }
      catch (x) { err.textContent = x.message; err.hidden = false; b.disabled = false; }
    } },
      el('p', {}, me.mode === 'spend' ? `Is inaam par aap ke ${num(t.points)} points istemal honge.` : 'Yeh inaam aik baar liya ja sakta hai. Aap ke points kam nahi honge.'),
      el('label', { htmlFor: 'er-phone' }, 'WhatsApp ya phone number'), phone,
      el('label', { htmlFor: 'er-address' }, 'Delivery address, shehar ke saath'), address, err,
      el('button.er-btn', { type: 'submit' }, 'Redeem Karein')));
  };

  /* Page */
  const copyBox = (label, value, done) => el('div.er-copy', {},
    el('span', {}, label), el('strong', {}, value),
    el('button.er-btn', { type: 'button', 'aria-label': `${label} copy karein`, onclick: () => copy(value, done) }, 'Copy'));
  const outside = (login) => el('div.er-out', {},
    el('h1', {}, 'Elvea Rewards'),
    el('p', {}, login
      ? 'Apna code, points aur inaam dekhne ke liye log in karein. Password ki zaroorat nahi.'
      : 'Aap ka account abhi member nahi hai. Koi bhi aik Elvéa product order karein. Order hote hi aap ka code yahan aur aap ki email par aa jayega.'),
    login ? el('ol.er-how', {},
      el('li', {}, 'Neeche "Log in karein" dabayein.'),
      el('li', {}, el('strong', {}, 'Email'), ' ke khaane mein wohi email likhein jis se order kiya tha, phir teer (→) dabayein.'),
      el('li', {}, 'Aap ki email par aik code aayega. Woh code likh dein.')) : null,
    login ? el('a.er-btn', { href: login }, 'Log in karein') : el('a.er-btn', { href: app.dataset.shop }, 'Products dekhein'),
    me && me.tiers ? tierList(me.tiers, false) : null);
  const tierList = (tiers, mine) => el('ol.er-tiers', {}, tiers.map((t) => {
    const pct = mine ? Math.max(0, Math.min(100, (me.have / t.points) * 100)) : 0;
    return el(`li${mine && t.reached ? '.is-reached' : ''}`, {},
      el('b', {}, num(t.points)), el('span.er-prize', {}, t.title),
      !mine ? null : t.can_redeem ? el('button.er-btn', { type: 'button', onclick: () => askRedeem(t) }, 'Redeem Karein')
        : t.status === 'pending' ? el('em', {}, 'Request pending')
        : t.status === 'fulfilled' && me.mode === 'milestone' ? el('em', {}, 'Mil gaya')
        : el('span.er-left', {}, me.have >= t.points ? '' : `${num(t.points - Math.max(me.have, 0))} baqi`),
      mine ? el('progress', { max: 100, value: pct, 'aria-label': `${t.title}: ${Math.round(pct)}%` }) : null);
  }));
  const KIND = { referral: 'Dost ki khareedari', adjust: 'Elvéa team', returned: 'Order wapas', redeem: 'Inaam liya', redeem_back: 'Points wapas', imported: 'Purane points' };

  const draw = () => {
    const m = me.member;
    const ready = me.tiers.filter((t) => t.can_redeem);
    const top = ready[ready.length - 1];
    app.replaceChildren(...[
      el('div.er-head', {},
        face('er-mid'),
        el('div', {}, el('h1', {}, m.name || 'Elvea Rewards'), el('button.er-link', { type: 'button', onclick: editProfile }, 'Naam ya photo badlein')),
        el('dl.er-stats', {},
          el('div', {}, el('dt', {}, 'Points'), el('dd', {}, num(me.mode === 'spend' ? me.balance : me.earned))),
          el('div', {}, el('dt', {}, 'Rank'), el('dd', {}, me.rank ? `#${me.rank}` : '–', el('small', {}, ` ${num(me.members)} mein se`))),
          el('div', {}, el('dt', {}, 'Dost ke orders'), el('dd', {}, num(me.friends))))),
      m.blocked ? el('p.er-error', { role: 'alert' }, 'Aap ka code abhi band hai. Tafseel ke liye hum se rabta karein.') : null,
      top ? el('div.er-congrats', { role: 'status' },
        el('div', {}, el('h2', {}, 'Congratulations!'), el('p', {}, `Aap ${num(top.points)} points tak pohanch gaye. "${top.title}" ab aap ka ho sakta hai.`)),
        el('button.er-btn', { type: 'button', onclick: () => askRedeem(top) }, 'Redeem Karein')) : null,
      el('section', {},
        m.code_ready ? null : el('p.er-note', {}, 'Aap ka code tayyar ho raha hai. Share karne se pehle thori dair baad page dobara kholein.'),
        el('div.er-copies', {}, copyBox('Referral Code', m.code, 'Code copy ho gaya'), copyBox('Shareable Link', link(), 'Link copy ho gaya')),
        el('p', {}, `Dost ko ${me.percent}% extra off milta hai. Us ki payment confirm hone par aap ko points milte hain.`),
        el('h2', {}, 'Social media par share karein'),
        el('div.er-post', {},
          el('img', { src: photo(), width: 1080, height: 1080, alt: `Share hone wali photo: Elvéa ke products, aap ka naam aur code ${m.code}` }),
          el('div', {},
            el('p', {}, 'Link jahan bhi share karein, yeh photo saath jati hai.'),
            m.avatar ? null : el('button.er-link', { type: 'button', onclick: editProfile }, 'Is mein apni photo lagayein'),
            shareRow()))),
      el('section', {}, el('h2', {}, 'Inaam'), me.tiers.length ? tierList(me.tiers, true) : el('p', {}, 'Inaam jald aa rahe hain.')),
      el('section', {}, el('h2', {}, 'Achievements'),
        el('ul.er-badges', {}, achievements().map((a) => el(`li${a.done ? '.is-done' : ''}`, {},
          el('strong', {}, a.title), el('span', {}, a.line),
          a.done ? el('button.er-link', { type: 'button', onclick: () => openCard(a) }, 'Post banayein') : el('em', {}, a.how))))),
      el('section', {}, el('h2', {}, 'Points ki history'),
        me.history.length ? el('table.er-history', {}, el('tbody', {}, me.history.map((h) => el('tr', {},
          el('td', {}, new Date(h.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })),
          el('td', {}, KIND[h.kind] || '', h.note ? el('small', {}, h.note) : null),
          el('td', {}, `${h.points > 0 ? '+' : '−'}${num(Math.abs(h.points))}`)))))
        : el('p', {}, 'Abhi koi points nahi. Apna link aik dost ko bhej kar shuru karein.')),
      live].filter(Boolean));
    // Made ready in advance, because phones only open their share sheet right after a tap.
    cardFile(achievements()[0]).catch(() => {});
    if (top) {
      let seen = '';
      try { seen = localStorage.getItem('er-top'); localStorage.setItem('er-top', String(top.id)); } catch { /* the celebration may repeat */ }
      if (seen !== String(top.id)) app.querySelector('.er-congrats').classList.add('is-new');
    }
  };
  const load = async () => {
    try {
      me = await api('/me');
      if (me.member) draw(); else app.replaceChildren(outside(null));
    } catch (e) {
      if (e.status === 401 || app.dataset.login) app.replaceChildren(outside(app.dataset.login || '/account/login'));
      else app.replaceChildren(el('div.er-out', {}, el('p.er-error', { role: 'alert' }, e.message), el('button.er-btn', { type: 'button', onclick: load }, 'Dobara koshish karein')));
    }
  };
  load();
})();
