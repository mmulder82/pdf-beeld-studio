// Draai met:  node --test "tests/*.test.cjs"   (heeft Playwright met Chromium nodig)
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const serve = require('./server.cjs');

let server, browser;
before(async () => { server = await serve(); browser = await chromium.launch(); });
after(async () => { await browser.close(); server.close(); });

const open = async (options = {}) => {
    const page = await (await browser.newContext({ locale: 'nl-NL', ...options })).newPage();
    page.on('pageerror', (e) => { throw e; });
    await page.goto(server.url, { waitUntil: 'networkidle' });
    return page;
};
const current = (page) => page.textContent('.help-toc [aria-current]');

const addPdf = async (page) => {
    await page.waitForFunction(() => !document.getElementById('btnPick').disabled);
    await page.evaluate(async () => {
        const { PDFDocument } = await import('/lib/pdf-lib/dist/pdf-lib.esm.min.js');
        const doc = await PDFDocument.create();
        doc.addPage([300, 400]).drawText('Tekst'); doc.addPage([300, 400]).drawText('Tekst');
        const files = new DataTransfer(); files.items.add(new File([await doc.save()], 'a.pdf', { type: 'application/pdf' }));
        const input = document.getElementById('fileInput'); input.files = files.files; input.dispatchEvent(new Event('change'));
    });
    await page.waitForSelector('.thumb >> nth=1');
};

test('help: opent bij wat je doet, en toetsen in de help raken het document niet', async () => {
    const page = await open();
    const at = async (title) => {
        await page.keyboard.press('F1');
        assert.equal(await current(page), title);
        await page.click('#help-close');
    };
    await at('Een bestand openen');
    await addPdf(page);
    await at('Pagina\'s verslepen, draaien en verwijderen');
    await page.click('#btnSearch');
    await at('Zoeken in de tekst');
    await page.click('#btnSearchClose');
    await page.click('#btnRedact');
    await at('Gegevens lakken');
    await page.keyboard.press('F1');
    await page.focus('#help-close');
    await page.keyboard.press('Delete');
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('#redactBar'), true);   // Esc sloot alleen de help
    assert.equal(await page.locator('.thumb').count(), 2);
    await page.click('#btnRedactDone');
    await page.click('#btnSign');
    await at('Ondertekenen');
    const ids = await page.evaluate(() => [...HELP.onderwerpNu.toString().matchAll(/'(\w+)'(?=[;: ]|$)/gm)].map((m) => m[1]).filter((id) => /^[a-z]+$/.test(id)).map((id) => HELP.nl.onderwerpen.some((o) => o.id === id)));
    assert.ok(ids.length > 5 && ids.every(Boolean), String(ids));
    assert.doesNotMatch(await page.textContent('#help-body'), /\*\*|~|\bMod\b|undefined/);
    await page.context().close();
});

test('help: de werkbalk past nog op elke breedte', async () => {
    const page = await open();
    await addPdf(page);
    for (const width of [1600, 1411, 1410, 1000, 761, 760, 701, 700, 640, 600, 560, 521, 520, 400, 375]) {
        await page.setViewportSize({ width, height: 700 });
        const name = await page.evaluate(() => { const r = document.querySelector('.brand').getBoundingClientRect(); return !r.width || r.width >= 40; });
        assert.ok(name, `${width}: geen plek voor de bestandsnaam`);
        const right = await page.evaluate(() => Math.max(...[...document.querySelectorAll('.toolbar button')].filter((b) => b.getClientRects().length).map((b) => b.getBoundingClientRect().right)));
        assert.ok(right <= width, `${width}: ${right}`);
    }
    await page.context().close();
});

test('help: zoeken, verwijzingen en Wat is nieuw', async () => {
    const page = await open();
    await page.click('[data-help]');
    await page.fill('#help-search', 'heic');
    assert.equal(await page.locator('.help-body section:visible').count(), 1);
    assert.equal(await page.textContent('#help-found'), '1 onderwerp gevonden');
    await page.fill('#help-search', 'xyzxyz');
    assert.match(await page.textContent('#help-found'), /Niets gevonden/);
    // Esc wist eerst het zoeken en sluit daarna pas de help
    await page.keyboard.press('Escape');
    assert.equal(await page.isVisible('#help-dialog'), true);
    assert.equal(await page.inputValue('#help-search'), '');
    await page.click('#help-start .help-ref >> nth=0');
    assert.equal(await current(page), 'PDF\'s samenvoegen');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'PDF\'s samenvoegen');
    const gap = await page.evaluate(() => document.activeElement.getBoundingClientRect().top - document.getElementById('help-body').getBoundingClientRect().top);
    assert.ok(gap >= 0 && gap < 40, `kop staat ${gap} px onder de bovenrand`);
    // Ook het laatste onderwerp blijft aangewezen
    await page.click('.help-toc button >> text=Sneltoetsen');
    await page.waitForTimeout(100);
    assert.equal(await current(page), 'Sneltoetsen');
    await page.click('#help-news');
    assert.equal(await page.isVisible('#help-dialog'), false);
    assert.equal(await page.isVisible('#versionDialog'), true);
    await page.context().close();
});

test('help: past op een telefoon', async () => {
    const page = await open({ viewport: { width: 375, height: 700 } });
    await page.click('[data-help]');
    const fits = await page.evaluate(() => [document.documentElement, document.querySelector('#help-dialog'), document.querySelector('#help-body')].map((e) => e.scrollWidth <= e.clientWidth));
    assert.deepEqual(fits, [true, true, true]);
    await page.context().close();
});
