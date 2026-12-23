// Draai met:  node --test "tests/*.test.cjs"   (heeft Playwright met Chromium nodig)
const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const zlib = require('node:zlib');
const { chromium } = require('playwright');
const serve = require('./server.cjs');

let server, browser, context, page, errors;
before(async () => { server = await serve(); browser = await chromium.launch(); });
after(async () => { await browser.close(); server.close(); });
beforeEach(async () => {
  context = await browser.newContext({ locale: 'nl-NL', viewport: { width: 1400, height: 900 } });
  // Zonder bewaarvenster wordt het resultaat gedownload; dat is te testen
  await context.addInitScript(() => { delete window.showSaveFilePicker; delete window.showOpenFilePicker; });
  page = await context.newPage();
  page.setDefaultTimeout(8000);
  errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(server.url);
  await page.waitForLoadState('networkidle');
});
afterEach(async () => { await context.close(); assert.deepEqual(errors, []); });

// Drie pagina's; pagina 1 heeft een link naar pagina 2 en 3, pagina 3 is zelf gedraaid.
const fixture = () => page.evaluate(async () => {
  const { PDFDocument, StandardFonts, degrees, PDFName } = await import('/lib/pdf-lib/dist/pdf-lib.esm.min.js');
  const doc = await PDFDocument.create();
  doc.setTitle('Dossier Smit'); doc.setAuthor('Jan Smit');
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = [0, 1, 2].map(() => doc.addPage([400, 500]));
  pages[0].drawText('Inwoner Jan Smit woont hier.', { x: 40, y: 400, size: 16, font });
  pages[0].drawText('Openbare tekst.', { x: 40, y: 300, size: 16, font });
  pages[1].drawText('Tweede pagina over Geheim.', { x: 40, y: 400, size: 16, font });
  pages[2].drawText('Derde pagina, ook Smit.', { x: 40, y: 400, size: 16, font });
  pages[2].setRotation(degrees(90));
  const link = (target) => doc.context.register(doc.context.obj({
    Type: 'Annot', Subtype: 'Link', Rect: [40, 40, 100, 60], Border: [0, 0, 0], P: pages[0].ref, Dest: [target.ref, 'Fit'],
  }));
  pages[0].node.set(PDFName.of('Annots'), doc.context.obj([link(pages[1]), link(pages[2])]));
  return doc.saveAsBase64();
});

async function open(files) {
  await page.setInputFiles('#fileInput', files);
  await page.waitForSelector('.page canvas');
}
async function openFixture() { await open([{ name: 'dossier.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await fixture(), 'base64') }]); }

async function save() {
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#btnSave')]);
  return { name: download.suggestedFilename(), bytes: fs.readFileSync(await download.path()) };
}

// Alles wat in het bestand zit, ook in ingepakte en niet-gebruikte onderdelen
function contents(bytes) {
  const raw = bytes.toString('latin1');
  let all = raw;
  for (const m of raw.matchAll(/stream\r?\n/g)) {
    try { all += zlib.inflateSync(bytes.subarray(m.index + m[0].length), { finishFlush: zlib.constants.Z_SYNC_FLUSH }).toString('latin1'); } catch (_) { /* geen Flate */ }
  }
  return all;
}
const has = (bytes, word) => {
  const all = contents(bytes), hex = Buffer.from(word, 'latin1').toString('hex').toUpperCase();
  return all.includes(word) || all.includes(hex) || all.includes(Buffer.from('\ufeff' + word, 'utf16le').swap16().toString('hex').toUpperCase());
};

const pagesOf = (bytes) => page.evaluate(async (b64) => {
  const lib = await import('/lib/pdfjs-dist/build/pdf.min.mjs');
  const pdf = await lib.getDocument({ data: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)) }).promise;
  const out = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const p = await pdf.getPage(i);
    const vp = p.getViewport({ scale: 1 });
    const canvas = document.createElement('canvas');
    canvas.width = vp.width; canvas.height = vp.height;
    await p.render({ canvas, viewport: vp }).promise;
    const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let x1 = 1e9, y1 = 1e9, x2 = -1, y2 = -1, dark = 0;
    for (let k = 0; k < d.length; k += 4) {
      if (d[k] > 40) continue;
      const x = (k / 4) % canvas.width, y = Math.floor(k / 4 / canvas.width);
      dark++; x1 = Math.min(x1, x); x2 = Math.max(x2, x); y1 = Math.min(y1, y); y2 = Math.max(y2, y);
    }
    out.push({ text: (await p.getTextContent()).items.map((t) => t.str).join(' '), w: vp.width, h: vp.height, dark, box: [x1, y1, x2, y2] });
  }
  return out;
}, bytes.toString('base64'));

async function drawBox(index, fx1, fy1, fx2, fy2) {
  const el = page.locator('.page').nth(index);
  await el.scrollIntoViewIfNeeded();
  const b = await el.boundingBox();
  await page.mouse.move(b.x + b.width * fx1, b.y + b.height * fy1);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * fx2, b.y + b.height * fy2, { steps: 4 });
  await page.mouse.up();
}

test('controle: zonder lakken zit de tekst er wel in', async () => {
  await openFixture();
  const { name, bytes } = await save();
  assert.equal(name, 'dossier.pdf');
  assert.ok(has(bytes, 'Smit') && has(bytes, 'Geheim'));
});

test('zelf een vlak trekken: tekst weg, andere pagina\'s blijven tekst', async () => {
  await openFixture();
  await page.click('#btnRedact');
  await drawBox(0, 0.05, 0.15, 0.9, 0.24);
  assert.equal(await page.locator('.page .anno-redact').count(), 1);
  const { name, bytes } = await save();
  assert.equal(name, 'dossier - gelakt.pdf');
  const pages = await pagesOf(bytes);
  assert.equal(pages.length, 3);
  assert.equal(pages[0].text, '');
  assert.match(pages[1].text, /Geheim/);
  assert.match(pages[2].text, /Smit/);
  assert.ok(!has(bytes, 'Inwoner Jan'), 'tekst van de gelakte pagina zit nog in het bestand');
  assert.ok(!has(bytes, 'Dossier Smit') && !has(bytes, 'Jan Smit'), 'titel of auteur zit er nog in');
  assert.ok(pages[0].dark > 400 * 0.85 * 500 * 0.09 * 0.9);
});

test('alle zoekresultaten lakken, ook op een gedraaide pagina en via een link', async () => {
  await openFixture();
  await page.click('#btnSearch');
  await page.fill('#searchInput', 'smit');
  await page.waitForFunction(() => !document.getElementById('btnRedactHits').hidden);
  assert.equal(await page.textContent('#btnRedactHits'), 'Lak alle 2 resultaten');
  await page.click('#btnRedactHits');
  await page.waitForFunction(() => document.getElementById('searchCount').textContent === 'Geen resultaten');
  const { bytes } = await save();
  assert.ok(!has(bytes, 'Smit'));
  assert.ok(has(bytes, 'Geheim'));
  const pages = await pagesOf(bytes);
  assert.deepEqual([pages[2].w, pages[2].h], [500, 400]);   // blijft liggend
});

test('een verwijderde pagina blijft niet achter via een link', async () => {
  await openFixture();
  await page.locator('.thumb').nth(1).click();
  await page.click('#btnDelete');
  const { bytes } = await save();
  assert.ok(!has(bytes, 'Geheim'));
  assert.equal((await pagesOf(bytes)).length, 2);
});

test('draaien na het lakken: het vlak blijft op zijn plek', async () => {
  await openFixture();
  await page.click('#btnRedact');
  await drawBox(1, 0.1, 0.1, 0.5, 0.3);
  await page.keyboard.press('Escape');
  await page.locator('.thumb').nth(1).click();
  await page.click('#btnRotR');
  const { bytes } = await save();
  const p = (await pagesOf(bytes))[1];
  assert.deepEqual([p.w, p.h], [500, 400]);
  // (40..200, 50..150) op 400x500, een kwartslag met de klok mee: x = 500 - y
  const [x1, y1, x2, y2] = p.box;
  assert.ok(Math.abs(x1 - 350) <= 3 && Math.abs(x2 - 450) <= 3 && Math.abs(y1 - 40) <= 3 && y2 >= 197, String(p.box));
});

test('ongedaan maken en verwijderen van een vlak', async () => {
  await openFixture();
  await page.click('#btnRedact');
  await drawBox(0, 0.1, 0.1, 0.5, 0.3);
  await page.click('#btnUndo');
  assert.equal(await page.locator('.page .anno-redact').count(), 0);
  await page.click('#btnRedo');
  await page.click('#btnRedactDone');
  await page.locator('.page .anno-redact').click();
  await page.keyboard.press('Delete');
  assert.equal(await page.locator('.page .anno-redact').count(), 0);
  assert.equal((await save()).name, 'dossier.pdf');
});

test('een plaatje lakken: de pixels zijn zwart en het blijft een plaatje', async () => {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 600; c.height = 400;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#f00'; g.fillRect(100, 100, 100, 100);
    return c.toDataURL('image/png').split(',')[1];
  });
  await open([{ name: 'foto.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') }]);
  await page.click('#btnRedact');
  await drawBox(0, 0.1, 0.2, 0.4, 0.6);
  const { name, bytes } = await save();
  assert.equal(name, 'foto - gelakt.png');
  const rgb = await page.evaluate(async (b) => {
    const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))]));
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
    return [[150, 150], [101, 101], [500, 300]].map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3).join());
  }, bytes.toString('base64'));
  assert.deepEqual(rgb, ['0,0,0', '0,0,0', '255,255,255']);
});

test('ingevuld formulierveld onder een vlak is ook weg', async () => {
  const b64 = await page.evaluate(async () => {
    const { PDFDocument } = await import('/lib/pdf-lib/dist/pdf-lib.esm.min.js');
    const doc = await PDFDocument.create();
    const p = doc.addPage([400, 500]);
    doc.getForm().createTextField('naam').addToPage(p, { x: 40, y: 400, width: 200, height: 24 });
    return doc.saveAsBase64();
  });
  await open([{ name: 'form.pdf', mimeType: 'application/pdf', buffer: Buffer.from(b64, 'base64') }]);
  await page.locator('.form-layer input').fill('Pietersen');
  await page.keyboard.press('Escape');
  await page.click('#btnRedact');
  await drawBox(0, 0.05, 0.12, 0.7, 0.24);
  const { bytes } = await save();
  assert.ok(!has(bytes, 'Pietersen'));
  assert.equal((await pagesOf(bytes))[0].text, '');
});
