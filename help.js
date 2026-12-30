// Het helpvenster. De teksten staan in help-teksten.js. Dit bestand is gelijk in Markdown Studio en
// PDF & Beeld Studio: pas je het hier aan, neem het dan ook over in de andere app.
//
// Opmaak in de teksten: "- " en "1. " voor lijsten, "| a | b |" voor een tabel (eerste rij is de kop),
// **vet**, en ~teken voor teken~. **Naam van een onderwerp** wordt een verwijzing. "Mod" wordt Ctrl of ⌘.
(() => {
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
    const lang = () => (window.I18n && HELP[window.I18n.lang] ? window.I18n.lang : 'nl');
    const keys = (s) => s.replace(/Mod\+((?:Alt\+)?(?:Shift\+)?)/g, (m, rest) => (isMac ? `⌘${rest.replace('Alt+', '⌥').replace('Shift+', '⇧')}` : `Ctrl+${rest}`)).replace(/\bMod\b/g, isMac ? '⌘' : 'Ctrl');
    const plain = (s) => keys(s).normalize('NFD').replace(/\p{M}/gu, '').replace(/[*~|]/g, '').toLowerCase();
    const el = (tag, props, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children); return node; };

    const title = el('h2', { id: 'help-title' });
    const search = el('input', { id: 'help-search', type: 'text', autocomplete: 'off', spellcheck: false });
    const found = el('p', { id: 'help-found', className: 'help-found' });
    found.setAttribute('role', 'status');
    const toc = el('nav', { className: 'help-toc' });
    const body = el('div', { id: 'help-body', className: 'help-body', tabIndex: 0 });
    body.setAttribute('role', 'region');
    body.setAttribute('aria-labelledby', 'help-title');
    const news = el('button', { id: 'help-news', type: 'button' });
    const close = el('button', { id: 'help-close', type: 'button' });
    const dialog = el('dialog', { id: 'help-dialog', className: 'dialog help-dialog' },
        el('div', { className: 'help-head' }, title, search),
        found,
        el('div', { className: 'help-layout' }, toc, body),
        el('div', { className: 'dialog-actions' }, news, close));
    dialog.setAttribute('aria-labelledby', 'help-title');
    news.className = HELP.knop;
    close.className = `${HELP.knop} primary`;
    document.body.append(dialog);

    let items = [];   // per onderwerp: { id, group, text, section, link }

    function inline(text, ownTitle) {
        return keys(text).split(/(\*\*[^*]+\*\*|~[^~]+~)/).filter(Boolean).map((part) => {
            if (part[0] === '~' && part.length > 2) return el('code', { textContent: part.slice(1, -1) });
            if (!part.startsWith('**')) return part;
            const name = part.slice(2, -2);
            const target = HELP[lang()].onderwerpen.find((o) => o.titel === name && name !== ownTitle);
            if (!target) return el('strong', { textContent: name });
            return el('button', { type: 'button', className: 'help-ref', textContent: name, onclick: () => { clearSearch(); goTo(target.id, true); } });
        });
    }

    function render(text, ownTitle) {
        return text.trim().split(/\n\s*\n/).map((block) => {
            const lines = block.split('\n').map((l) => l.trim());
            if (lines[0].startsWith('|')) {
                const rows = lines.map((l) => l.slice(1, -1).split('|').map((c) => c.trim()));
                const row = (cells, tag) => el('tr', {}, ...cells.map((c) => {
                    const cell = el(tag, {}, ...inline(c, ownTitle));
                    if (tag === 'th') cell.scope = 'col';
                    return cell;
                }));
                return el('table', {}, el('thead', {}, row(rows[0], 'th')), el('tbody', {}, ...rows.slice(1).map((r) => row(r, 'td'))));
            }
            const list = [[/^- /, 'ul'], [/^\d+\. /, 'ol']].find(([re]) => re.test(lines[0]));
            if (list) return el(list[1], {}, ...lines.map((l) => el('li', {}, ...inline(l.replace(list[0], ''), ownTitle))));
            return el('p', {}, ...inline(lines.join(' '), ownTitle));
        });
    }

    function nameButtons() {
        const { labels } = HELP[lang()];
        document.querySelectorAll('[data-help]').forEach((button) => {
            button.title = `${labels.titel} (F1)`;
            button.setAttribute('aria-label', labels.titel);
        });
    }

    // Pas bij het openen, en opnieuw als de taal is gewisseld
    let built = null;
    function build() {
        if (built === lang()) return;
        built = lang();
        const { labels, onderwerpen } = HELP[built];
        title.textContent = labels.titel;
        search.placeholder = labels.zoek;
        search.setAttribute('aria-label', labels.zoek);
        toc.setAttribute('aria-label', labels.inhoud);
        news.textContent = labels.nieuw;
        close.textContent = labels.sluiten;
        items = onderwerpen.map((o) => {
            const heading = el('h3', { id: `help-h-${o.id}`, textContent: o.titel, tabIndex: -1 });
            const section = el('section', { id: `help-${o.id}` }, heading, ...render(o.tekst, o.titel));
            section.setAttribute('aria-labelledby', heading.id);
            const link = el('button', { type: 'button', textContent: o.titel, onclick: () => goTo(o.id, true) });
            return { id: o.id, group: o.groep, text: plain(`${o.titel} ${o.groep} ${o.tekst}`), section, link };
        });
        toc.replaceChildren(...[...new Set(items.map((i) => i.group))].map((group) => el('div', {},
            el('p', { textContent: group }),
            el('ul', {}, ...items.filter((i) => i.group === group).map((i) => el('li', {}, i.link))))));
        body.replaceChildren(...items.map((i) => i.section));
    }

    function mark(id) {
        for (const i of items) {
            if (i.id !== id) { i.link.removeAttribute('aria-current'); continue; }
            i.link.setAttribute('aria-current', 'true');
            // Houd de regel in beeld in de lijst met onderwerpen
            const line = i.link.getBoundingClientRect(), list = toc.getBoundingClientRect();
            if (line.top < list.top) toc.scrollTop += line.top - list.top - 8;
            else if (line.bottom > list.bottom) toc.scrollTop += line.bottom - list.bottom + 8;
        }
    }

    function goTo(id, focus) {
        const item = items.find((i) => i.id === id) || items[0];
        body.scrollTop = item === items[0] ? 0 : item.section.querySelector('h3').offsetTop - 4;
        mark(item.id);
        if (focus) item.section.querySelector('h3').focus({ preventScroll: true });
    }

    // Toont alleen de onderwerpen waarin alle woorden voorkomen
    function filter() {
        const words = plain(search.value).split(/\s+/).filter(Boolean);
        let count = 0;
        for (const i of items) {
            const hit = words.every((w) => i.text.includes(w));
            i.section.hidden = !hit;
            i.link.parentElement.hidden = !hit;
            if (hit) count++;
        }
        for (const group of toc.children) group.hidden = !group.querySelector('li:not([hidden])');
        const { labels } = HELP[lang()];
        found.textContent = !words.length ? '' : count === 0 ? labels.geen : count === 1 ? labels.een : labels.meer.replace('{n}', count);
        body.scrollTop = 0;
        mark((items.find((i) => !i.section.hidden) || {}).id);
    }
    function clearSearch() { search.value = ''; filter(); }

    // Opent bij het onderwerp dat past bij wat je aan het doen bent
    function open() {
        if (dialog.open) return;
        build();
        search.value = '';
        const topic = HELP.onderwerpNu();
        dialog.showModal();
        filter();
        goTo(topic, false);
        search.focus();
    }

    search.addEventListener('input', filter);
    search.addEventListener('keydown', (e) => { if (e.key === 'Escape' && search.value) { e.preventDefault(); clearSearch(); } });
    body.addEventListener('scroll', () => {
        const visible = items.filter((i) => !i.section.hidden);
        const atEnd = body.scrollTop + body.clientHeight >= body.scrollHeight - 2;
        // Onderaan past het laatste onderwerp niet altijd bovenin beeld; laat dan de gekozen regel staan
        if (atEnd && visible.some((i) => i.link.hasAttribute('aria-current') && i.section.offsetTop >= body.scrollTop - 2)) return;
        const current = visible.filter((i) => i.section.offsetTop <= body.scrollTop + 24).pop();
        if (current) mark(current.id);
    }, { passive: true });
    news.addEventListener('click', () => { dialog.close(); document.querySelector(HELP.versieKnop).click(); });
    close.addEventListener('click', () => dialog.close());
    document.querySelectorAll('[data-help]').forEach((button) => button.addEventListener('click', open));
    document.addEventListener('keydown', (e) => { if (e.key === 'F1') { e.preventDefault(); open(); } });
    document.addEventListener('languagechange', nameButtons);
    nameButtons();
})();
