// The photo that goes out with every share: all five products, the member's picture, name and code.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';

const path = (name) => fileURLToPath(new URL(`../public/card/${name}`, import.meta.url));
GlobalFonts.registerFromPath(path('marcellus.ttf'), 'ElveaHead');
GlobalFonts.registerFromPath(path('figtree.ttf'), 'ElveaText');
GlobalFonts.registerFromPath(path('league.ttf'), 'ElveaCode');
GlobalFonts.registerFromPath(path('naskh.ttf'), 'ElveaUrdu');

const HEAD = 'ElveaHead, ElveaUrdu', TEXT = 'ElveaText, ElveaUrdu', CODE = 'ElveaCode, ElveaText';
const INK = '#1E2A3A', GOLD = '#D7B96E';
// size: how tall the bottle stands next to the others. foot: empty space under it in the photo.
const BOTTLES = [['silva', 1.1, .045], ['beads', 1.25, .09], ['clare', .9, .125], ['aura', 1.2, .1], ['soltint', 1.3, .105]];
let shelf;
const bottles = () => { shelf ??= Promise.all(BOTTLES.map(async ([name, size, foot]) => ({ size, foot, img: await loadImage(readFileSync(path(`${name}.webp`))) }))); return shelf; };

export const FORMATS = { wide: [1200, 630], tall: [1080, 1350] };

export const drawCard = async ({ name = '', code, percent, avatar = null, host, title = '', line = '' }, format = 'wide') => {
  const [W, H] = FORMATS[format] || FORMATS.wide;
  const tall = H > W;
  const c = createCanvas(W, H), x = c.getContext('2d');
  const fit = (value, family, size, max) => { do { x.font = `${size}px ${family}`; size -= 2; } while (x.measureText(value).width > max && size > 18); };

  // Background: brand navy with a warm light behind the bottles.
  x.fillStyle = INK; x.fillRect(0, 0, W, H);
  const light = (cx, cy, r, color) => { const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, color); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, W, H); };
  const shelfX = tall ? W / 2 : 850, floor = tall ? 1010 : 500;
  light(shelfX, floor - 190, tall ? 620 : 520, 'rgba(188,150,67,.62)');

  // All five bottles.
  const ref = tall ? 330 : 296, gap = tall ? 192 : 134;
  const list = await bottles();
  for (const i of [0, 4, 1, 3, 2]) {
    const b = list[i], h = ref * b.size, w = h * (b.img.width / b.img.height), cx = shelfX + (i - 2) * gap, front = i === 2 ? 26 : Math.abs(i - 2) === 1 ? 12 : 0;
    const g = x.createRadialGradient(0, 0, 0, 0, 0, ref * .3);
    g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.save(); x.translate(cx, floor + front); x.scale(1, .14); x.fillStyle = g; x.fillRect(-ref, -ref, ref * 2, ref * 2); x.restore();
    x.drawImage(b.img, cx - w / 2, floor + front - h * (1 - b.foot), w, h);
  }

  // The member.
  const face = async (cx, cy, r) => {
    let photo = null;
    if (avatar) { try { photo = await loadImage(Buffer.from(avatar.split(',')[1], 'base64')); } catch { /* the first letter is shown instead */ } }
    x.fillStyle = GOLD; x.beginPath(); x.arc(cx, cy, r + 7, 0, 7); x.fill();
    x.save(); x.beginPath(); x.arc(cx, cy, r, 0, 7); x.clip();
    if (photo) x.drawImage(photo, cx - r, cy - r, r * 2, r * 2);
    else {
      x.fillStyle = '#F3EDE3'; x.fillRect(cx - r, cy - r, r * 2, r * 2);
      x.fillStyle = INK; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `${r * 1.15}px ${HEAD}`; x.fillText(([...(name || 'E')][0]).toUpperCase(), cx, cy + r * .06); x.textBaseline = 'alphabetic';
    }
    x.restore();
  };
  // Below the bottles, or beside them, sits the code in brand gold.
  const who = name || 'Elvéa member';
  if (tall) {
    x.textAlign = 'center'; x.fillStyle = '#fff'; x.font = `64px ${HEAD}`; x.fillText('ELVÉA', W / 2, 108);
    await face(W / 2, 288, 122);
    x.textAlign = 'center'; x.fillStyle = '#fff'; fit(who, HEAD, 68, 940); x.fillText(who, W / 2, 500);
    const small = title ? `${title}${line ? `. ${line}` : ''}` : 'Elvea Rewards Member';
    x.fillStyle = GOLD; fit(small, TEXT, 34, 940); x.fillText(small, W / 2, 556);
    x.fillStyle = GOLD; x.fillRect(0, 1090, W, 260);
    x.fillStyle = INK; x.font = `34px ${TEXT}`; x.fillText(`Mera code lagayein, ${percent}% extra off paayein`, W / 2, 1144);
    fit(code, CODE, 136, 960); x.fillText(code, W / 2, 1268);
    x.font = `32px ${TEXT}`; x.fillText(host, W / 2, 1322);
  } else {
    await face(152, 160, 92);
    x.textAlign = 'left'; x.fillStyle = '#fff'; x.font = `40px ${HEAD}`; x.fillText('ELVÉA', 280, 132);
    x.fillStyle = GOLD; x.font = `27px ${TEXT}`; x.fillText('Rewards Member', 280, 172);
    x.fillStyle = '#fff';
    // A long name takes two lines instead of becoming tiny.
    x.font = `44px ${HEAD}`;
    const words = who.split(' ');
    if (x.measureText(who).width > 440 && words.length > 1) {
      let cut = 1, best = Infinity;
      for (let i = 1; i < words.length; i++) { const w = Math.max(x.measureText(words.slice(0, i).join(' ')).width, x.measureText(words.slice(i).join(' ')).width); if (w < best) { best = w; cut = i; } }
      const two = [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
      fit(two[0].length > two[1].length ? two[0] : two[1], HEAD, 50, 440); x.fillText(two[0], 56, 312); x.fillText(two[1], 56, 362);
    } else { fit(who, HEAD, 66, 440); x.fillText(who, 56, 345); }
    x.font = `28px ${TEXT}`; x.fillText('Mera code lagayein aur', 56, 424); x.fillText(`${percent}% extra off paayein`, 56, 460);
    x.fillStyle = GOLD; x.fillRect(0, 542, W, 88);
    x.fillStyle = INK; fit(code, CODE, 76, 560); x.fillText(code, 56, 613);
    x.textAlign = 'right'; x.font = `32px ${TEXT}`; x.fillText(host, W - 56, 598);
  }
  return c.encode('jpeg', 88);
};
