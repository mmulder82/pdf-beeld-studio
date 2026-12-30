// Draai met:  node --test "tests/*.test.cjs"   (heeft Playwright met Chromium nodig)
// Blauwe knoppen, teksten en links halen contrast 4,5 op 1 (WCAG 2.2, niveau AA), licht en donker.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const serve = require('./server.cjs');

let server, browser;
before(async () => { server = await serve(); browser = await chromium.launch(); });
after(async () => { await browser.close(); server.close(); });

for (const colorScheme of ['light', 'dark']) {
    test(`blauw is goed leesbaar (${colorScheme})`, async () => {
        const page = await browser.newPage({ colorScheme });
        await page.goto(server.url);
        const ratios = await page.evaluate(() => {
            const css = getComputedStyle(document.documentElement);
            const box = document.createElement('i');
            document.body.append(box);
            const rgb = (name) => { box.style.color = css.getPropertyValue(name); return getComputedStyle(box).color.match(/[\d.]+/g).map(Number); };
            const lum = (c) => { const [r, g, b] = c.map((x) => { const v = x / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
            const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
            const soft = rgb('--accent-soft');
            const surface = rgb('--surface');
            const tinted = surface.map((v, i) => v * (1 - soft[3]) + soft[i] * soft[3]);
            return {
                knop: ratio(rgb('--on-accent'), rgb('--accent')),
                aanwijzen: ratio(rgb('--on-accent'), rgb('--accent-hover')),
                tekst: ratio(rgb('--accent-text'), surface),
                getint: ratio(rgb('--accent-text'), tinted),
            };
        });
        await page.close();
        for (const [name, value] of Object.entries(ratios)) assert.ok(value >= 4.5, `${name}: ${value.toFixed(2)}`);
    });
}
