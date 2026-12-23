// Plaatjes: lezen, omzetten en bijsnijden. Alles gebeurt met wat de browser zelf kan; geen extra bibliotheek.
// Een plaatje is { bmp, x, y, w, h, alpha, jpeg }: het gelezen plaatje plus de uitsnede daarvan in pixels.
// Bijsnijden maakt alleen een nieuwe uitsnede; pas bij het bewaren worden de pixels weggeschreven.

const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const IMAGE_NAME = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i;
export const IMAGE_ACCEPT = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif', '.heic', '.heif'];
const QUALITY = 0.95;

export const extOf = (name) => (/\.([a-z0-9]{1,5})$/i.exec(name || '') || [])[1] || '';
export const mimeOf = (ext) => MIME[String(ext).toLowerCase()] || null;
export const stripImageExt = (name) => String(name || '').replace(IMAGE_NAME, '');
export const isImageFile = (f) => !!f && (/^image\/(jpeg|png|webp|gif|bmp|avif|heic|heif)$/.test(f.type) || IMAGE_NAME.test(f.name || ''));

let webpOk = null;
export function canWriteWebp() {
  if (webpOk === null) {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    webpOk = c.toDataURL('image/webp').startsWith('data:image/webp');
  }
  return webpOk;
}

// In welk bestandstype bewaren we dit plaatje? Hetzelfde als het origineel, als de browser dat kan maken.
export function saveExt(file) {
  const ext = extOf(file.name);
  const mime = mimeOf(ext) || (Object.values(MIME).includes(file.type) ? file.type : null);
  if (mime === 'image/webp' && !canWriteWebp()) return 'png';
  if (mime) return mimeOf(ext) ? ext : { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[mime];
  return /^hei[cf]$/i.test(ext) || /hei[cf]/.test(file.type) ? 'jpg' : 'png';
}

export async function readImage(file) {
  let bmp;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (_) {
    if (/hei[cf]/i.test(file.type + ' ' + extOf(file.name))) {
      throw new Error(`“${file.name}” is een HEIC-foto en die kan deze browser niet openen. Bewaar de foto eerst als JPG, of open hem in Safari.`);
    }
    throw new Error(`“${file.name}” kon niet worden gelezen. Is het een geldig plaatje?`);
  }
  const jpeg = mimeOf(saveExt(file)) === 'image/jpeg';
  return { bmp, x: 0, y: 0, w: bmp.width, h: bmp.height, jpeg, alpha: !jpeg && hasAlpha(bmp) };
}

function hasAlpha(bmp) {
  const s = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * s));
  c.height = Math.max(1, Math.round(bmp.height * s));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 255) return true;
  return false;
}

// Teken de uitsnede, gedraaid (0/90/180/270, met de klok mee), en geef de bytes van het bestand terug.
// `overlay(ctx)` tekent er iets overheen in de ongedraaide ruimte van de uitsnede (in pixels).
export async function encodeImage(image, mime, rotation = 0, overlay = null) {
  const { bmp, x, y, w, h } = image;
  const c = document.createElement('canvas');
  [c.width, c.height] = rotation % 180 ? [h, w] : [w, h];
  try {
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('Dit plaatje is te groot voor deze browser.');
    if (mime === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(rotation * Math.PI / 180);
    ctx.translate(-w / 2, -h / 2);
    ctx.drawImage(bmp, x, y, w, h, 0, 0, w, h);
    if (overlay) await overlay(ctx);
    const blob = await new Promise((ok) => c.toBlob(ok, mime, QUALITY));
    if (!blob) throw new Error('Dit plaatje is te groot voor deze browser.');
    if (blob.type !== mime) throw new Error('Deze browser kan dit bestandstype niet maken. Kies PNG of JPG.');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    c.width = c.height = 0;
  }
}

// Paginagrootte in punten: past binnen A4 (staand of liggend); kleine plaatjes worden niet opgeblazen.
export function pageSize(w, h) {
  const [maxW, maxH] = w > h ? [841.89, 595.28] : [595.28, 841.89];
  const s = Math.min(0.75, maxW / w, maxH / h);
  return { w: Math.max(1, w * s), h: Math.max(1, h * s) };
}

// Uitsnede in de gedraaide weergave (in pixels) -> uitsnede in het ongedraaide plaatje van W × H.
export function unrotateRect(r, rotation, W, H) {
  switch (rotation) {
    case 90: return { x: r.y, y: H - r.x - r.w, w: r.h, h: r.w };
    case 180: return { x: W - r.x - r.w, y: H - r.y - r.h, w: r.w, h: r.h };
    case 270: return { x: W - r.y - r.h, y: r.x, w: r.h, h: r.w };
    default: return { ...r };
  }
}

/* ---------- Bijsnijkader ---------- */
// Legt een kader over `host` dat W × H pixels voorstelt. onChange krijgt { x, y, w, h } in hele pixels.
export function createCropper(host, W, H, onChange) {
  const layer = document.createElement('div');
  layer.className = 'crop-layer';
  const frame = document.createElement('div');
  frame.className = 'crop-frame';
  frame.tabIndex = 0;
  frame.setAttribute('role', 'group');
  frame.setAttribute('aria-label', 'Bijsnijkader. Pijltjestoetsen verplaatsen het kader, Shift met een pijltje maakt het groter of kleiner, Enter snijdt bij, Escape annuleert.');
  for (const d of ['n', 'e', 's', 'w', 'nw', 'ne', 'se', 'sw']) {
    const g = document.createElement('span');
    g.className = 'crop-grip crop-' + d;
    g.dataset.dir = d;
    frame.append(g);
  }
  // Alles buiten het kader wordt donker; apart van het kader, zodat de grepen aan de rand heel blijven.
  const shade = document.createElement('div');
  shade.className = 'crop-shade';
  const hole = document.createElement('div');
  shade.append(hole);
  layer.append(shade, frame);
  host.append(layer);

  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  let rect = { x: 0, y: 0, w: W, h: H };
  const isFull = () => rect.w === W && rect.h === H;

  function set(r) {
    const w = clamp(Math.round(r.w), 1, W), h = clamp(Math.round(r.h), 1, H);
    rect = { x: clamp(Math.round(r.x), 0, W - w), y: clamp(Math.round(r.y), 0, H - h), w, h };
    for (const { style } of [frame, hole]) {
      style.left = rect.x / W * 100 + '%';
      style.top = rect.y / H * 100 + '%';
      style.width = rect.w / W * 100 + '%';
      style.height = rect.h / H * 100 + '%';
    }
    onChange({ ...rect });
  }
  const point = (ev) => {
    const b = layer.getBoundingClientRect();
    return [clamp((ev.clientX - b.left) / b.width * W, 0, W), clamp((ev.clientY - b.top) / b.height * H, 0, H)];
  };

  let drag = null;
  layer.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0 || drag) return;
    ev.preventDefault();
    frame.focus({ preventScroll: true });
    layer.setPointerCapture(ev.pointerId);
    const [px, py] = point(ev);
    const dir = ev.target.dataset.dir;
    // Buiten het kader, of als het hele plaatje nog is gekozen: trek een nieuw kader.
    const mode = dir ? 'grip' : (ev.target === frame && !isFull() ? 'move' : 'new');
    drag = { id: ev.pointerId, mode, dir, px, py, start: { ...rect }, x0: ev.clientX, y0: ev.clientY };
  });
  layer.addEventListener('pointermove', (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const [px, py] = point(ev), s = drag.start;
    if (drag.mode === 'move') { set({ ...s, x: s.x + px - drag.px, y: s.y + py - drag.py }); return; }
    if (drag.mode === 'new') {
      if (Math.hypot(ev.clientX - drag.x0, ev.clientY - drag.y0) < 5) return;   // een klik is nog geen kader
      set({ x: Math.min(px, drag.px), y: Math.min(py, drag.py), w: Math.abs(px - drag.px), h: Math.abs(py - drag.py) });
      return;
    }
    const b = layer.getBoundingClientRect();
    const minW = Math.min(W, Math.max(1, 12 / b.width * W)), minH = Math.min(H, Math.max(1, 12 / b.height * H));
    let l = s.x, t = s.y, r = s.x + s.w, bt = s.y + s.h;
    const dx = px - drag.px, dy = py - drag.py;
    if (drag.dir.includes('w')) l = clamp(l + dx, 0, r - minW);
    if (drag.dir.includes('e')) r = clamp(r + dx, l + minW, W);
    if (drag.dir.includes('n')) t = clamp(t + dy, 0, bt - minH);
    if (drag.dir.includes('s')) bt = clamp(bt + dy, t + minH, H);
    set({ x: l, y: t, w: r - l, h: bt - t });
  });
  const end = (ev) => { if (drag && ev.pointerId === drag.id) drag = null; };
  layer.addEventListener('pointerup', end);
  layer.addEventListener('pointercancel', end);

  set(rect);
  frame.focus({ preventScroll: true });
  return {
    get rect() { return { ...rect }; },
    isFull,
    // Pijltjestoetsen: verplaatsen, of met Shift de rechter- en onderrand verschuiven.
    nudge(key, resize) {
      const step = Math.max(1, Math.round(Math.max(W, H) / 200));
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[key];
      if (!d) return false;
      if (resize) set({ ...rect, w: Math.min(rect.w + d[0], W - rect.x), h: Math.min(rect.h + d[1], H - rect.y) });
      else set({ ...rect, x: rect.x + d[0], y: rect.y + d[1] });
      return true;
    },
    destroy() { layer.remove(); },
  };
}
