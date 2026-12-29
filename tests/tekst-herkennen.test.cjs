// Draai met:  node --test "tests/*.test.cjs"   (heeft Playwright met Chromium nodig)
// Tekst herkennen in scans, met de echte herkenning uit lib/tesseract.
const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright');
const serve = require('./server.cjs');

let server, browser, context, page, errors;
before(async () => { server = await serve(); browser = await chromium.launch(); });
after(async () => { await browser.close(); server.close(); });
beforeEach(async () => {
  context = await browser.newContext({ locale: 'nl-NL', viewport: { width: 1400, height: 900 } });
  await context.addInitScript(() => { delete window.showSaveFilePicker; delete window.showOpenFilePicker; });
  page = await context.newPage();
  page.setDefaultTimeout(20000);
  errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(server.url);
  await page.waitForLoadState('networkidle');
});
afterEach(async () => { await context.close(); assert.deepEqual(errors, []); });

const LINES = ['Verslag van de vergadering', 'Aanwezig zijn Jan Smit en', 'de coördinator financiën.', 'Datum: 12 december 2026'];
const POS = { x: 60, y: 90, step: 40, size: 20 };   // punten, vanaf linksboven

// Een PDF met plaatjes van tekst. rotate: /Rotate van de pagina; turn: de scan zelf ligt gedraaid; stamp: echte tekst erbij.
const scan = (pages) => page.evaluate(async ([pages, LINES, POS]) => {
  const { PDFDocument, StandardFonts, degrees } = await import('/lib/pdf-lib/dist/pdf-lib.esm.min.js');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const { rotate = 0, turn = 0, stamp = '', text = '' } of pages) {
    const [W, H] = [420, 595], S = 3;
    const side = (turn + rotate) % 180 !== 0;
    const p = doc.addPage(side ? [H, W] : [W, H]);
    if (text) { p.drawText(text, { x: 40, y: 400, size: 14, font }); continue; }
    const c = document.createElement('canvas');
    c.width = (side ? H : W) * S; c.height = (side ? W : H) * S;
    const g = c.getContext('2d');
    g.fillStyle = '#fbfaf5'; g.fillRect(0, 0, c.width, c.height);
    g.translate(c.width / 2, c.height / 2); g.rotate((turn - rotate) * Math.PI / 180); g.scale(S, S); g.translate(-W / 2, -H / 2);
    g.fillStyle = '#222'; g.font = `${POS.size}px "Liberation Sans", Arial, sans-serif`;
    LINES.forEach((l, i) => g.fillText(l, POS.x, POS.y + i * POS.step));
    const img = await doc.embedPng(c.toDataURL('image/png'));
    p.drawImage(img, { x: 0, y: 0, width: p.getWidth(), height: p.getHeight() });
    if (stamp) p.drawText(stamp, { x: 250, y: 30, size: 10, font });
    if (rotate) p.setRotation(degrees(rotate));
  }
  return Array.from(await doc.save());
}, [pages, LINES, POS]);

const open = async (bytes) => {
  await page.setInputFiles('#fileInput', { name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.from(bytes) });
  await page.waitForSelector('.has-doc');
};
const recognize = async () => {
  await page.click('#btnOcr');
  await page.waitForFunction(() => /Tekst herkend/.test(document.getElementById('toasts').textContent));
};
const save = async () => {
  const wait = page.waitForEvent('download');
  await page.click('#btnSave');
  return fs.readFileSync(await (await wait).path());
};
// Tekst per pagina, met de plek van elk stuk in de weergave (punten vanaf linksboven)
const read = (bytes) => page.evaluate(async (b) => {
  const pdfjs = await import('/lib/pdfjs-dist/build/pdf.min.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(b) }).promise;
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i), vp = p.getViewport({ scale: 1 });
    const items = (await p.getTextContent()).items.filter((t) => t.str.trim());
    out.push({
      text: items.map((t) => t.str).join(' ').replace(/\s+/g, ' '),
      items: items.map((t) => { const m = pdfjs.Util.transform(vp.transform, t.transform); return { s: t.str.trim(), x: m[4], y: m[5], w: t.width, up: m[1] === 0 || Math.abs(m[1]) < 0.01 ? Math.sign(m[0]) : 0 }; }),
    });
  }
  return out;
}, Array.from(bytes));

test('een scan herkennen, doorzoeken en doorzoekbaar bewaren, op de goede plek', async () => {
  await open(await scan([{}, { text: 'Gewone pagina met echte tekst erop' }]));
  await page.waitForSelector('#ocrBar:not([hidden])');
  assert.match(await page.textContent('#ocrText'), /Eén pagina is een scan/);
  await recognize();
  assert.ok(await page.isHidden('#ocrBar'));

  await page.click('#btnSearch');
  await page.fill('#searchInput', 'coordinator financien');
  await page.waitForFunction(() => document.getElementById('searchCount').textContent === '1 van 1');
  const [hit, sheet] = await page.evaluate(() => ['.viewer .hit', '.viewer .page'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
  const pt = sheet.w / 420;
  const top = (hit.y - sheet.y) / pt, base = POS.y + 2 * POS.step;
  assert.ok(top < base - 13 && top > base - 26, `bovenkant ${top}`);
  assert.ok((hit.y - sheet.y + hit.h) / pt >= base, 'onderkant');

  const [scanPage, normal] = await read(await save());
  for (const l of LINES) assert.ok(scanPage.text.includes(l), `${l} | ${scanPage.text}`);
  assert.equal(normal.text, 'Gewone pagina met echte tekst erop');
  const jan = scanPage.items.find((t) => t.s.startsWith('Verslag'));
  assert.ok(Math.abs(jan.x - POS.x) < 4 && Math.abs(jan.y - POS.y) < 5, JSON.stringify(jan));
});

test('een bewaarde scan is daarna gewoon een PDF met tekst', async () => {
  await open(await scan([{}]));
  await page.waitForSelector('#ocrBar:not([hidden])');
  await recognize();
  const bytes = await save();
  await page.click('#btnClose');
  await open(bytes);
  await page.waitForTimeout(600);
  assert.ok(await page.isHidden('#ocrBar'));
  await page.click('#btnSearch');
  await page.fill('#searchInput', 'Jan Smit');
  await page.waitForFunction(() => document.getElementById('searchCount').textContent === '1 van 1');
});

test('gedraaide scans: via de pagina zelf en na zelf rechtzetten', async () => {
  await open(await scan([{ rotate: 90 }, { turn: 90 }]));
  await page.waitForSelector('#ocrBar:not([hidden])');
  await page.click('.thumb >> nth=1');
  await page.click('#btnRotL');
  await recognize();
  const pages = await read(await save());
  for (const p of pages) {
    for (const l of LINES) assert.ok(p.text.includes(l), `${l} | ${p.text}`);
    const v = p.items.find((t) => t.s.startsWith('Verslag'));
    assert.equal(v.up, 1, 'leesrichting');
    assert.ok(Math.abs(v.x - POS.x) < 4 && Math.abs(v.y - POS.y) < 5, JSON.stringify(v));
  }
});

test('lakken op een scan: alle resultaten, en geen herkende tekst in het bestand', async () => {
  await open(await scan([{}, {}]));
  await page.waitForSelector('#ocrBar:not([hidden])');
  await recognize();
  await page.click('#btnSearch');
  await page.fill('#searchInput', 'Smit');
  await page.waitForFunction(() => /van 2/.test(document.getElementById('searchCount').textContent));
  await page.click('#btnSearchNext');
  // Alleen de tweede pagina lakken
  await page.click('.thumb >> nth=0');
  await page.keyboard.press('Delete');
  await page.waitForFunction(() => /van 1/.test(document.getElementById('searchCount').textContent));
  await page.click('#btnRedactHits');
  const bytes = await save();
  const pages = await read(bytes);
  assert.equal(pages.length, 1);
  assert.equal(pages[0].text, '');
});

test('een stempel met echte tekst wordt niet dubbel opgenomen', async () => {
  await open(await scan([{ stamp: 'Ingekomen 14-12' }]));
  await page.waitForSelector('#ocrBar:not([hidden])');
  await recognize();
  const [p] = await read(await save());
  assert.equal(p.text.split('Ingekomen').length - 1, 1);
  assert.ok(p.text.includes(LINES[0]));
});

test('stoppen, en een gewone PDF krijgt geen aanbod', async () => {
  await open(await scan([{}, {}, {}]));
  await page.waitForSelector('#ocrBar:not([hidden])');
  await page.click('#btnOcr');
  await page.waitForFunction(() => /pagina 1 van 3/.test(document.getElementById('ocrText').textContent));
  await page.click('#btnOcr');
  await page.waitForFunction(() => /^2 pagina/.test(document.getElementById('ocrText').textContent) && !document.getElementById('ocrBar').hidden);
  await page.click('#btnOcr');
  await page.waitForFunction(() => /herkend op 2 pagina/.test(document.getElementById('toasts').textContent));
  const pages = await read(await save());
  for (const p of pages) assert.ok(p.text.includes(LINES[1]));
  await page.click('#btnClose');
  await open(await scan([{ text: 'Kort' }]));
  await page.waitForTimeout(500);
  assert.ok(await page.isHidden('#ocrBar'));
});

test('document sluiten tijdens het herkennen, en daarna een ander document', async () => {
  await open(await scan([{}, {}]));
  await page.waitForSelector('#ocrBar:not([hidden])');
  await page.click('#btnOcr');
  await page.waitForFunction(() => /pagina 1 van 2/.test(document.getElementById('ocrText').textContent));
  page.on('dialog', (d) => d.accept());
  await page.click('#btnClose');
  await open(await scan([{}]));
  await page.waitForSelector('#ocrBar:not([hidden])');
  await recognize();
  const pages = await read(await save());
  assert.equal(pages.length, 1);
  assert.ok(pages[0].text.includes(LINES[1]));
});
