// Draai met:  node --test "tests/*.test.cjs"   (heeft Playwright met Chromium nodig)
// De losse app: installeren, bestanden openen vanaf de computer en werken zonder internet.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const serve = require('./server.cjs');

const ROOT = path.join(__dirname, '..');
let server, browser;
before(async () => { server = await serve(); browser = await chromium.launch(); });
after(async () => { await browser.close(); server.close(); });

// Alsof de computer een bestand met de app opent: een echte schrijfbare verwijzing (in de browseropslag).
const launchWith = (context, name, make) => context.addInitScript(`(() => {
  const queue = { setConsumer(fn) { (async () => {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(${JSON.stringify(name)}, { create: true });
    const w = await handle.createWritable(); await w.write(await (${make})()); await w.close();
    fn({ files: [handle] });
  })(); } };
  Object.defineProperty(window, 'launchQueue', { value: queue, configurable: true });
})()`);

test('installeerbaar, zonder fouten in het manifest', async () => {
  const page = await (await browser.newContext()).newPage();
  await page.goto(server.url);
  const cdp = await page.context().newCDPSession(page);
  assert.deepEqual((await cdp.send('Page.getAppManifest')).errors, []);
  // Zonder eigen "id": anders krijgen alle apps op hetzelfde websiteadres hetzelfde kenmerk en overschrijven ze elkaar.
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.id, undefined);
  for (const icon of manifest.icons) assert.ok(fs.existsSync(path.join(ROOT, icon.src)), icon.src);
  await page.context().close();
});

test('alle bestanden van de app staan in sw.js', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const lijst = [...sw.matchAll(/^  '([^']+)',?$/gm)].map((m) => m[1]);
  for (const f of lijst) assert.ok(fs.existsSync(path.join(ROOT, f)), `${f} bestaat niet`);
  const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const nodig = [...fs.readdirSync(ROOT).filter((f) => /\.(js|css)$/.test(f) && f !== 'sw.js'), ...walk('lib').filter((f) => !/LICENSE|\.md$/.test(f))];
  for (const f of nodig) assert.ok(lijst.includes(f.split(path.sep).join('/')), `${f} ontbreekt in sw.js`);
});

const PDF = `async () => {
  const { PDFDocument } = await import('/lib/pdf-lib/dist/pdf-lib.esm.min.js');
  const doc = await PDFDocument.create(); doc.addPage([300, 400]); doc.addPage([300, 400]);
  return doc.save();
}`;

test('PDF vanaf de computer: openen, en Bewaar werkt het origineel bij', async () => {
  const context = await browser.newContext({ locale: 'nl-NL' });
  await launchWith(context, 'contract.pdf', PDF);
  const page = await context.newPage();
  await page.goto(server.url);
  await page.waitForFunction(() => /2 pagina/.test(document.getElementById('docInfo').textContent));
  assert.match(await page.textContent('#docInfo'), /origineel/);
  await page.click('#btnDelete');
  await page.click('#btnSave');
  await page.waitForFunction(async () => {
    const f = await (await (await navigator.storage.getDirectory()).getFileHandle('contract.pdf')).getFile();
    const { PDFDocument } = await import('/lib/pdf-lib/dist/pdf-lib.esm.min.js');
    // Tijdens het wegschrijven is het bestand even niet leesbaar: dan bij de volgende ronde opnieuw kijken.
    return (await f.arrayBuffer().then((b) => PDFDocument.load(b)).catch(() => null))?.getPageCount() === 1;
  }, null, { timeout: 8000 });
  await context.close();
});

test('werkt zonder internet', async () => {
  const context = await browser.newContext({ locale: 'nl-NL' });
  const page = await context.newPage();
  await page.goto(server.url);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => !document.getElementById('btnPick').disabled);
  assert.ok(await page.isVisible('#btnPick'));
  assert.ok(await page.isHidden('#loadError'));
  await context.close();
});

test('koppeling zonder window.opener, zoals in de geïnstalleerde app', async () => {
  const context = await browser.newContext({ locale: 'nl-NL', viewport: { width: 1400, height: 900 } });
  const page = await context.newPage();
  await page.goto(server.url);
  const id = 'a'.repeat(32);
  await page.evaluate(async (kenmerk) => {
    const { PDFDocument } = await import('/lib/pdf-lib/dist/pdf-lib.esm.min.js');
    const doc = await PDFDocument.create(); doc.addPage([400, 500]);
    const bytes = (await doc.save()).slice().buffer;
    const naam = 'im-koppeling-' + kenmerk;
    const kanaal = new BroadcastChannel(naam);
    navigator.locks.request(naam, () => new Promise((los) => { window.laatLos = los; }));
    window.uitkomst = new Promise((klaar) => {
      kanaal.onmessage = ({ data }) => {
        if (data.type === 'pdftool:klaar') kanaal.postMessage({ type: 'im:open', versie: 1, sessie: 's', label: 'Test', modus: 'nieuw', bestanden: [{ naam: 'Contract.pdf', bytes }] });
        else if (data.type === 'pdftool:resultaat') {
          klaar([data.naam, String.fromCharCode(...new Uint8Array(data.bytes, 0, 5))]);
          kanaal.postMessage({ type: 'im:ontvangen', versie: 1, sessie: 's', ok: true, bestandsnaam: data.naam });
        }
      };
    });
  }, id);
  const [tab] = await Promise.all([context.waitForEvent('page'), page.evaluate((k) => { window.open('./#koppeling=' + k, '_blank', 'noopener'); }, id)]);
  await tab.click('#btnReturn:not([disabled])');
  await tab.click('#btnReturnOk');
  assert.deepEqual(await page.evaluate(() => window.uitkomst), ['Contract - bewerkt.pdf', '%PDF-']);
  await tab.waitForFunction(() => /toegevoegd bij/.test(document.body.innerText));
  // Is de andere tool dicht, dan zegt de app dat meteen
  await page.evaluate(() => window.laatLos());
  await tab.click('#btnReturn:not([disabled])');
  await tab.waitForFunction(() => /is gesloten/.test(document.body.innerText));
  assert.equal(await tab.evaluate(() => document.getElementById('returnDialog').open), false);
  await context.close();
});
