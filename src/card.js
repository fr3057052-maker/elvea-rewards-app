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

export const SIZE = 1080;

export const drawCard = async ({ name = '', code, percent, avatar = null, host, title = '', line = '' }) => {
  const W = SIZE, H = SIZE;
  const c = createCanvas(W, H), x = c.getContext('2d');
  const fit = (value, family, size, max) => { do { x.font = `${size}px ${family}`; size -= 2; } while (x.measureText(value).width > max && size > 18); };

  // Background: brand navy with a warm light behind the bottles.
  const floor = 742;
  x.fillStyle = INK; x.fillRect(0, 0, W, H);
  const light = x.createRadialGradient(W / 2, floor - 190, 0, W / 2, floor - 190, 600);
  light.addColorStop(0, 'rgba(188,150,67,.68)'); light.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = light; x.fillRect(0, 0, W, H);

  // All five bottles.
  const ref = 350, gap = 196;
  const list = await bottles();
  for (const i of [0, 4, 1, 3, 2]) {
    const b = list[i], h = ref * b.size, w = h * (b.img.width / b.img.height), cx = W / 2 + (i - 2) * gap, front = i === 2 ? 34 : Math.abs(i - 2) === 1 ? 16 : 0;
    const g = x.createRadialGradient(0, 0, 0, 0, 0, ref * .3);
    g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.save(); x.translate(cx, floor + front); x.scale(1, .14); x.fillStyle = g; x.fillRect(-ref, -ref, ref * 2, ref * 2); x.restore();
    x.drawImage(b.img, cx - w / 2, floor + front - h * (1 - b.foot), w, h);
  }

  // The member: picture, name, and what they reached.
  const cx = 162, cy = 162, r = 98;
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
  const who = name || 'Elvéa member', small = title ? `${title}${line ? `. ${line}` : ''}` : 'Rewards Member', left = 300, room = W - left - 56;
  x.textAlign = 'left'; x.fillStyle = '#fff'; x.font = `40px ${HEAD}`; x.fillText('ELVÉA', left, 106);
  fit(who, HEAD, 74, room); x.fillText(who, left, 184);
  x.fillStyle = GOLD; fit(small, TEXT, 33, room); x.fillText(small, left, 236);

  // The code in brand gold.
  x.fillStyle = GOLD; x.fillRect(0, 836, W, H - 836);
  x.textAlign = 'center'; x.fillStyle = INK; x.font = `36px ${TEXT}`; x.fillText(`Mera code lagayein, ${percent}% extra off paayein`, W / 2, 892);
  fit(code, CODE, 128, 960); x.fillText(code, W / 2, 1006);
  x.font = `32px ${TEXT}`; x.fillText(host, W / 2, 1054);
  return c.encode('jpeg', 88);
};
