// Draai met:  node --test "tests/*.test.cjs"   (heeft Playwright met Chromium nodig)
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const serve = require('./server.cjs');

let server, browser;
before(async () => { server = await serve(); browser = await chromium.launch(); });
after(async () => { await browser.close(); server.close(); });

test('versienummer: overal gelijk, oplopend, en te lezen in de app', async () => {
  const page = await (await browser.newContext({ locale: 'nl-NL' })).newPage();
  await page.goto(server.url);
  await page.waitForFunction(() => !document.getElementById('btnPick').disabled);
  const log = await page.evaluate(() => CHANGELOG);
  const version = log[0].version;

  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const used = [
    ...read('index.html').matchAll(/(?:src|href)="[^"/:]+\.(?:js|css)(?:\?v=([^"]*))?"/g),
    ...read('app.js').matchAll(/from '\.\/[^'?]+\.js(?:\?v=([^']*))?'/g),
  ].map((m) => m[1]);
  assert.ok(used.length >= 5);
  assert.deepEqual([...new Set(used)], [version]);

  const number = (v) => v.split('.').reduce((n, part) => n * 1000 + Number(part), 0);
  log.forEach((v, i) => {
    assert.match(v.version, /^\d+\.\d+\.\d+$/);
    if (i) assert.ok(number(v.version) < number(log[i - 1].version) && v.datum <= log[i - 1].datum, v.version);
  });

  const start = page.locator('#empty .version-btn');
  assert.equal(await start.textContent(), `v${version}`);
  await start.click();
  assert.match(await page.textContent('#versionList h3 >> nth=0'), /^v[\d.]+ \d+ \p{L}+ \d{4}$/u);
  await page.click('#btnVersionClose');

  // Met een document staat het nummer onder de miniaturen; Delete in het venster verwijdert geen pagina.
  await page.evaluate(async () => {
    const { PDFDocument } = await import('/lib/pdf-lib/dist/pdf-lib.esm.min.js');
    const doc = await PDFDocument.create(); doc.addPage([300, 400]); doc.addPage([300, 400]);
    const files = new DataTransfer(); files.items.add(new File([await doc.save()], 'a.pdf', { type: 'application/pdf' }));
    const input = document.getElementById('fileInput'); input.files = files.files; input.dispatchEvent(new Event('change'));
  });
  await page.waitForSelector('.thumb >> nth=1');
  await page.click('.sidebar .version-btn');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Escape');
  assert.equal(await page.isVisible('#versionDialog'), false);
  assert.equal(await page.locator('.thumb').count(), 2);
  await page.context().close();
});
