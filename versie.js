// Versienummer en wat er per versie nieuw is. Bij elke nieuwe versie: zet hem hier bovenaan en geef
// hetzelfde nummer aan elke ?v= in index.html en bovenin app.js (een test controleert dat).
const CHANGELOG = [
  { version: '1.8.2', datum: '2026-12-30', items: [
    'Open je een PDF of plaatje vanuit de Informatiemanagement-app, dan opent die in de geïnstalleerde app als je die hebt, en niet meer in een tabblad.',
  ] },
  { version: '1.8.1', datum: '2026-12-30', items: [
    'De knop voor de help ziet er nu uit zoals in de Informatiemanagement-app.',
  ] },
  { version: '1.8.0', datum: '2026-12-30', items: [
    'Er is nu een help. Klik rechtsboven op het vraagteken of druk op F1. De help opent bij wat je aan het doen bent, en je kunt erin zoeken.',
    'Op een smal scherm en op een telefoon vallen er geen knoppen meer buiten beeld.',
  ] },
  { version: '1.7.0', datum: '2026-12-30', items: [
    'Je ziet nu linksonder welke versie van PDF & Beeld Studio je gebruikt. Klik op het nummer om te lezen wat er nieuw is.',
  ] },
  { version: '1.6.1', datum: '2026-12-30', items: [
    'Blauwe knoppen en teksten zijn beter leesbaar in de donkere weergave.',
  ] },
  { version: '1.6.0', datum: '2026-12-29', items: [
    'Tekst herkennen in scans, op je eigen computer. Daarna kun je in de scan zoeken.',
  ] },
  { version: '1.5.0', datum: '2026-12-29', items: [
    'PDF & Beeld Studio is te installeren als losse app. Je opent er bestanden mee vanaf je computer, en de app werkt ook zonder internet.',
  ] },
  { version: '1.4.0', datum: '2026-12-23', items: [
    'Lakken: maak gegevens onleesbaar, met de hand of voor alle zoekresultaten tegelijk. Na het bewaren staat er niets meer onder het zwart.',
    'Hersteld: een verwijderde pagina kon via een link ongemerkt in het bewaarde bestand achterblijven.',
  ] },
  { version: '1.3.0', datum: '2026-12-23', items: [
    'Plaatjes openen, plakken, bijsnijden, draaien en bewaren, of als pagina toevoegen aan een PDF.',
    'De app heet nu PDF & Beeld Studio.',
  ] },
  { version: '1.2.0', datum: '2026-12-22', items: [
    'Zoeken in de tekst van een PDF met Ctrl+F (Mac: ⌘F).',
    'Hersteld: formuliervelden zijn weer in te vullen.',
    'De werkbalk en de miniaturen passen op een smal scherm.',
  ] },
  { version: '1.1.1', datum: '2026-12-14', items: [
    'De blauwe kleur is gelijk aan die van de Informatiemanagement-app.',
  ] },
  { version: '1.1.0', datum: '2026-11-23', items: [
    'PDF’s ondertekenen en invullen, met tekst, een datum of in de formuliervelden.',
    'Bijlagen uit de Informatiemanagement-app openen en het resultaat terugzetten.',
  ] },
  { version: '1.0.0', datum: '2026-11-18', items: [
    'Eerste versie: PDF’s samenvoegen en pagina’s verslepen, draaien en verwijderen.',
  ] },
];
const APP_VERSION = CHANGELOG[0].version;

(() => {
  const dialog = document.getElementById('versionDialog');
  const list = document.getElementById('versionList');
  const el = (tag, text) => { const node = document.createElement(tag); if (text) node.textContent = text; return node; };

  list.append(...CHANGELOG.map((v) => {
    const section = el('section');
    const date = el('time', new Date(`${v.datum}T12:00`).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: 'numeric' }));
    date.dateTime = v.datum;
    const heading = el('h3', `v${v.version} `);
    heading.append(date);
    const items = el('ul');
    items.append(...v.items.map((text) => el('li', text)));
    section.append(heading, items);
    return section;
  }));

  document.querySelectorAll('.version-btn').forEach((button) => {
    button.textContent = `v${APP_VERSION}`;
    button.title = `Wat is nieuw in versie ${APP_VERSION}`;
    button.setAttribute('aria-label', `v${APP_VERSION}, wat is nieuw`);
    button.addEventListener('click', () => { dialog.showModal(); list.scrollTop = 0; });
  });
  document.getElementById('btnVersionClose').addEventListener('click', () => dialog.close());
})();
