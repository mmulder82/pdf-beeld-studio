// De teksten van de help. Maak je een functie of wijzig je er een, werk dan hier de uitleg bij.
// De opmaak staat uitgelegd in help.js.
const HELP = {
  knop: 'tb-btn',
  versieKnop: '.version-btn',
  // Bij welk onderwerp de help opent, afhankelijk van wat je aan het doen bent
  onderwerpNu() {
    const shown = (id) => { const e = document.getElementById(id); return !!e && !e.closest('[hidden]') && e.getClientRects().length > 0; };
    if (shown('sigDialog') || shown('pinDialog') || shown('sigMenu')) return 'ondertekenen';
    if (shown('returnDialog')) return 'koppeling';
    if (shown('formatDialog')) return 'bewaren';
    if (shown('cropBar')) return 'bijsnijden';
    if (shown('redactBar')) return 'lakken';
    if (shown('searchBar')) return 'zoeken';
    if (shown('ocrBar')) return 'herkennen';
    if (document.body.classList.contains('is-image')) return 'bijsnijden';
    return document.body.classList.contains('has-doc') ? 'paginas' : 'start';
  },
  nl: {
    labels: {
      titel: 'Help', zoek: 'Zoek in de help', inhoud: 'Onderwerpen', nieuw: 'Wat is nieuw', sluiten: 'Sluiten',
      geen: 'Niets gevonden. Probeer een ander woord.', een: '1 onderwerp gevonden', meer: '{n} onderwerpen gevonden',
    },
    onderwerpen: [
      { id: 'start', groep: 'Aan de slag', titel: 'Een bestand openen', tekst: `
Sleep een PDF of plaatje in het venster, of klik op **Kies een bestand…**. Een schermafbeelding plak je met Mod+V.

- Het eerste bestand dat je opent, is de bron. **Bewaar** werkt dat bestand bij.
- Voeg je er meer bestanden bij, dan komen die achteraan. Zie **PDF's samenvoegen**.
- Met **Sluiten** begin je opnieuw.

Een PDF met een wachtwoord kun je niet openen. Haal eerst het wachtwoord eraf.` },
      { id: 'privacy', groep: 'Aan de slag', titel: 'Privacy', tekst: `
Alles gebeurt in je eigen browser. Je bestanden worden nergens naartoe gestuurd, ook niet bij het herkennen van tekst.

De app bewaart je documenten niet. Alleen een handtekening blijft bewaard als je dat zelf aanvinkt, in deze browser op dit apparaat.` },
      { id: 'samenvoegen', groep: 'Pagina\'s', titel: 'PDF\'s samenvoegen', tekst: `
1. Open de eerste PDF.
2. Sleep de andere PDF's of plaatjes in het venster, of klik op **Toevoegen**. Ze komen achteraan.
3. Zet de pagina's in de goede volgorde door de miniaturen te verslepen.
4. Klik op **Bewaar als…** voor een nieuw bestand. Met **Bewaar** werk je de eerste PDF bij.

Het gekleurde bolletje bij een miniatuur laat zien uit welk bestand de pagina komt. Onder de miniaturen staat welke kleur bij welk bestand hoort.` },
      { id: 'paginas', groep: 'Pagina\'s', titel: 'Pagina\'s verslepen, draaien en verwijderen', tekst: `
- **Selecteren**: klik op een miniatuur. Houd Mod ingedrukt om losse pagina's te kiezen, of Shift voor een reeks. Mod+A kiest alles.
- **Verplaatsen**: sleep de miniatuur, of gebruik Alt met pijl omhoog of omlaag.
- **Draaien**: gebruik de twee draaiknoppen in de werkbalk.
- **Verwijderen**: klik op **Verwijder** of druk op Delete.

Ging er iets mis? Met Mod+Z maak je het ongedaan.` },
      { id: 'ondertekenen', groep: 'Invullen en ondertekenen', titel: 'Ondertekenen', tekst: `
1. Klik op **Onderteken** en dan op **Nieuwe handtekening…** in het menu.
2. Teken je handtekening, typ je naam of kies een foto van je handtekening op wit papier.
3. Klik op **Plaats handtekening**. Hij komt op de pagina die in beeld is.
4. Sleep hem naar de juiste plek. Met het bolletje rechtsonder maak je hem groter of kleiner.

Een bewaarde handtekening staat de volgende keer klaar in het menu. Gebruiken anderen deze computer ook, beveilig hem dan met een wachtwoord. Wachtwoord vergeten? Verwijder de handtekening en maak een nieuwe.

Dit is een afbeelding van je handtekening, geen digitale handtekening met certificaat. Is die nodig, gebruik dan de dienst die je organisatie daarvoor heeft.` },
      { id: 'invullen', groep: 'Invullen en ondertekenen', titel: 'Een formulier invullen', tekst: `
- **Lichtblauwe velden** vul je direct in.
- **Geen velden?** Klik op **Tekst** en typ. Sleep het tekstvak naar de juiste plek. Met A− en A+ verander je de grootte.
- **Datum**: klik op **Onderteken** en dan op **Datum van vandaag**.
- **Tekst aanpassen**: klik nog eens op het tekstvak.
- **Weghalen**: selecteer het tekstvak en druk op Delete.

Na het bewaren staat alles vast in de pagina. Je kunt het formulier dan niet meer wijzigen.` },
      { id: 'lakken', groep: 'Gegevens weghalen', titel: 'Gegevens lakken', tekst: `
1. Klik op **Lakken** en sleep over wat weg moet.
2. Klik op **Klaar**. Een zwart vlak kun je nog verplaatsen, groter of kleiner maken, of verwijderen.
3. Klik op **Bewaar**. De app maakt een nieuw bestand met “gelakt” in de naam. Het origineel blijft heel.

Staat een naam op meer plekken? Zoek hem en klik op **Lak alle resultaten**. Zie **Zoeken in de tekst**. Een andere schrijfwijze vindt de app niet, dus loop het document altijd zelf na.

- In het bewaarde bestand staat niets meer onder het zwart. Dat is niet terug te draaien.
- Een gelakte pagina wordt een plaatje. Je kunt er niet meer in zoeken en een schermlezer kan hem niet voorlezen.
- Titel, auteur en onderwerp gaan niet mee. Controleer zelf of er een naam in de bestandsnaam staat.` },
      { id: 'zoeken', groep: 'Zoeken en scans', titel: 'Zoeken in de tekst', tekst: `
Klik op **Zoeken** of druk op Mod+F en typ een woord. Alle plekken worden geel, de plek waar je bent oranje. Bij de miniaturen staat hoe vaak het woord op elke pagina voorkomt.

- Enter gaat naar de volgende plek, Shift+Enter naar de vorige. Esc sluit het zoeken.
- Hoofdletters en accenten maken niet uit.
- Vindt de app niets? Dan is het waarschijnlijk een scan. Zie **Tekst in een scan herkennen**.` },
      { id: 'herkennen', groep: 'Zoeken en scans', titel: 'Tekst in een scan herkennen', tekst: `
Open je een scan, dan staat boven de pagina de knop **Herken tekst**. Daarna kun je in de scan zoeken. Na **Bewaar** werkt dat ook in andere programma's.

- Het werkt voor Nederlandse, getypte tekst. Handschrift lukt niet.
- Ligt een pagina op zijn kant, draai hem dan eerst recht.
- Herkennen maakt fouten. Controleer belangrijke gegevens, zoals namen en bedragen.
- Bij een los plaatje: druk op Mod+F, zoek een woord en klik op **Herken tekst**. Bewaar daarna als PDF.

Wil je de tekst verder bewerken? Bewaar de PDF en open hem in Markdown Studio.` },
      { id: 'bijsnijden', groep: 'Plaatjes', titel: 'Een plaatje bijsnijden', tekst: `
1. Open het plaatje en klik op **Bijsnijden**.
2. Sleep een kader over het deel dat je wilt houden. Je kunt de randen en hoeken daarna nog verslepen.
3. Klik op **Snijd bij** of druk op Enter. Esc annuleert.

- Een los plaatje blijft een plaatje. Met **Bewaar als…** kies je ook een ander type: JPG, PNG, WebP of PDF.
- Wat je wegsnijdt, is weg uit het bewaarde bestand. Ook de locatie en het cameratype gaan eruit.
- **Bewaar** overschrijft in Edge en Chrome het origineel. Wil je dat houden, kies dan **Bewaar als…**.
- Pagina's van een PDF kun je niet bijsnijden.
- HEIC-foto's van een iPhone openen alleen in Safari.` },
      { id: 'bewaren', groep: 'Bewaren', titel: 'Bewaren', tekst: `
- **Bewaar** (Mod+S) werkt in Edge en Chrome het originele bestand bij. De eerste keer vraagt de browser of dat mag.
- **Bewaar als…** (Mod+Shift+S) maakt een nieuw bestand.
- Verander je de naam bovenaan, dan maakt **Bewaar** een nieuw bestand met die naam.
- In Safari en Firefox komt het resultaat bij je downloads.

Een certificaat of digitale handtekening die al in de PDF zat, is na het bewaren niet meer geldig. Ook de bladwijzers gaan niet mee.` },
      { id: 'koppeling', groep: 'Bewaren', titel: 'Bijlagen uit de Informatiemanagement-app', tekst: `
Klik in de Informatiemanagement-app achter een PDF of plaatje op **Openen in PDF & Beeld Studio**. Ben je klaar, klik dan hier op **Terugzetten**. Je kiest een toevoeging aan de naam, zoals “ondertekend”.

Het resultaat komt als nieuwe bijlage terug. Het origineel verandert niet. Heb je PDF & Beeld Studio als losse app geïnstalleerd, dan opent het bestand in die app. Laat de Informatiemanagement-app wel open.` },
      { id: 'installeren', groep: 'Handig om te weten', titel: 'Installeren als losse app', tekst: `
- **Edge of Chrome**: klik op het installatie-icoon in de adresbalk. De app krijgt een eigen venster en icoon.
- **Safari**: kies **Archief** en dan **Voeg toe aan Dock**.

Daarna open je in Edge en Chrome bestanden met de rechtermuisknop: **Open met** en dan **PDF & Beeld Studio**. De app werkt ook zonder internet.` },
      { id: 'problemen', groep: 'Handig om te weten', titel: 'Als iets niet lukt', tekst: `
| Wat je ziet | Wat je kunt doen |
| Een knop reageert niet of de app vraagt om een breder venster | Maak het venster breder. Ondertekenen, tekst en lakken werken niet in een smal venster. |
| Het bestand wil niet open | Kijk of er een wachtwoord op zit en haal dat er eerst af. |
| Een bijlage opent in een tabblad, niet in de geïnstalleerde app | Ga in Edge naar **edge://apps**, kies **Details** bij PDF & Beeld Studio en zet het openen van links in de app aan. |
| **Bewaar** maakt een download | Je browser kan het origineel niet bijwerken. Gebruik Edge of Chrome. |
| Zoeken vindt niets | Het is waarschijnlijk een scan. Klik op **Herken tekst**. |
| Een teken wordt een vraagteken | Tekst die je toevoegt, kan alleen West-Europese letters bevatten. |` },
      { id: 'toetsen', groep: 'Handig om te weten', titel: 'Sneltoetsen', tekst: `
| Toets | Wat het doet |
| F1 | Help openen |
| Mod+O | Bestand openen of toevoegen |
| Mod+V | Plaatje plakken |
| Mod+S | Bewaren |
| Mod+Shift+S | Bewaren als nieuw bestand |
| Mod+F | Zoeken |
| Mod+Z | Ongedaan maken |
| Mod+Shift+Z | Opnieuw doen |
| Mod+A | Alle pagina's selecteren |
| Alt+pijl omhoog of omlaag | Pagina verplaatsen |
| Pijltjes | Handtekening of tekst verschuiven, met Shift in grotere stappen |
| Delete | Pagina, handtekening of tekst verwijderen |` },
    ],
  },
};
