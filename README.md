# 🗺️ Mijn Reizen

Een persoonlijke webapp die laat zien **waar je allemaal bent geweest en hoe**: met de fiets, lopend, met de trein, het vliegtuig, enzovoort. De gegevens komen uit Strava, Google Tijdlijn, Komoot en je foto's.

**Privacy:** alles draait in je eigen browser. Je bestanden worden lokaal ingelezen en opgeslagen (IndexedDB) en gaan nergens naartoe.

## Wat het nu kan

- Strava-export importeren (de hele `.zip` of alleen `activities.csv`, Engels of Nederlands)
- Google Tijdlijn-export importeren (Android `Timeline.json` en iPhone `location-history.json`): verplaatsingen met vervoersmiddel en bezochte plekken
- Ontdubbelen: staat een rit in Strava én in Google Tijdlijn, dan telt alleen de Strava-versie
- **Komoot en andere routebestanden** (GPX, TCX, FIT; los of in een zip): elk gelopen of gefietst bestand wordt een
  tocht met afstand, duur en hoogtemeters; geplande routes (zonder tijden) worden overgeslagen; tochten die ook in
  Strava staan, tellen één keer
- **Google Maps-geschiedenis** (Takeout „Mijn activiteit” → Maps, JSON) en **gelabelde plaatsen**:
  - tabblad **🔎 Maps**: zoekopdrachten, opgevraagde routes (met vervoer), bekeken plekken, gebruik per maand en per uur
  - "gepland en gedaan": ging je naar de bestemmingen waarvoor je een route opvroeg?
  - **opgevraagde routes aanvinken als gereden** (handig vóór je Tijdlijn begon): de app maakt er een rit over de
    echte weg van, met vertrekpunt naar keuze (bijv. Thuis), vervoer, eventueel een terugrit, en desgewenst voor alle
    routes naar dezelfde bestemming tegelijk. Adressen worden opgezocht via Nominatim (OpenStreetMap), met toestemming
  - kaartlaag "Maps-geschiedenis"; je gelabelde "Thuis" telt als thuis (bijv. voor Verst van huis)
- **NS / OV-chipkaart** (reishistorie als CSV, van Mijn NS of ov-chipkaart.nl):
  - treinreizen met exacte stations, getekend over het echte spoor, met kilometers over het spoor; bus/tram/metro apart
  - pagina **🚆 OV**: reiskosten per maand, prijs per km, vaste trajecten, stations, spits/dal, 1e klas,
    vergeten uitchecks, opvallende reizen (langste, duurste, vroegste, laatste), provinciehoofdsteden
  - stations op de kaart en OV-achievements (stations verzamelen, hoofdstedentour, stamgast, …)
  - gaat voor op Google Tijdlijn bij dezelfde reis
- **Google Foto's** (Takeout-zips, alle delen tegelijk) en **mappen met foto's** (locatie uit EXIF):
  - foto's op de kaart, gegroepeerd met voorbeeldfoto
  - foto's die je onderweg nam in de pop-up van een rit
  - "Op deze dag": wat deed je 1, 2, 3… jaar geleden
  - plekken uit foto's tellen mee voor gemeenten, landen en uiterste punten
- **Bewaren:** alles blijft in je browser bewaard tussen sessies; met **Back-up maken** sla je alles op in één bestand
  (bijv. voor in je cloudopslag) en met **Back-up terugzetten** zet je het terug, ook op een andere computer
- Statistiekendashboard:
  - totalen: afstand, tijd, activiteiten, hoogtemeters, bespaarde CO₂
  - kilometers per maand of jaar, per vervoersmiddel
  - verdeling per vervoersmiddel (km, tijd, aantal)
  - wanneer je onderweg bent (weekdag × uur)
  - jaren met elkaar vergelijken
  - records per vervoersmiddel, drukste dag, langste reeks
  - tabel met alle activiteiten
- **Kaart:**
  - achtergrond licht, donker, satelliet of terrein; **globe** en **3D-terrein**
  - routes gekleurd op vervoersmiddel, op jaar, of als **gloed** (vaak gereden = feller)
  - **tijdlijn** met afspeelknop: zie je reizen door de jaren heen verschijnen
  - **kraskaart**: de wereld is donker waar je nog niet was
  - treinreizen over het echte spoor, vluchten als bogen, foto's, plekken, stations, hittekaart
  - **auto-, fiets- en wandelritten op de weg leggen** (optioneel, met toestemming): via de gratis routeserver van
    OpenStreetMap (routing.openstreetmap.de, FOSSGIS). Begin-, eind- en tussenpunten van die ritten gaan daarvoor naar
    die server; één rit per seconde, elk resultaat wordt bewaard
  - gebieden: gemeenten, buitenlandse regio's en landen; klik voor details; routes lichten op onder de muis
  - **ritten zelf intekenen** (✏️): punten aanklikken, de lijn volgt wegen (auto, fiets, lopen), het spoor (trein) of
    gaat recht (vliegtuig, boot); met datum, naam en eventueel terugrit; via de pop-up weer te verwijderen
  - instellingen worden onthouden
- **Hoogtemeters schatten** (optioneel) voor fiets-, wandel- en hardlooptochten zonder hoogtedata (bijv. uit Google
  Tijdlijn), met de openbare hoogtekaart van Mapzen/AWS; gemarkeerd als geschat
- **Achievements** als medailles (brons, zilver, goud, platina), met confetti en een melding als je een nieuwe haalt
  (63+ badges, met de datum waarop je ze behaalde):
  - gebieden: provincies, alle 342 gemeenten, landen, continenten, Waddeneilanden, alle provincies per fiets
  - regio's in het buitenland: Duitse deelstaten, Belgische provincies, Zwitserse kantons, Franse departementen en regio's, …
  - afstand per vervoersmiddel, rond de aarde, naar de maan
  - prestaties: centurion, (halve) marathon, hoogtemeters, grote reisdag
  - gewoontes: reeksen, vroege vogel, nachtuil, elke maand actief
  - tegels: kaarttegels (zoom 14) op eigen kracht en je grootste aaneengesloten vierkant
  - gemeenten per provincie, landen in volgorde van je eerste bezoek, uiterste punten, verst van huis
- Kaartlagen **Gebieden** (bezochte gemeenten en landen) en **Tegels**
- **Reis herbeleven** (tab Reizen → ▶ Herbeleef deze reis): de hele reis als film op volledig scherm, met dagkaartjes, je foto's en je Polarsteps-teksten
- **Verlanglijst** (tab Kennis): plekken en toppen die je nog wilt bezoeken, met suggesties uit je Google Maps-zoekopdrachten; wordt vanzelf afgevinkt
- **Reis als verhaal**: per dag een hoofdstuk met kaartje, teksten, foto's en ritten; op te slaan als pdf
- **Bronnenoverzicht** en **delen vanaf je telefoon**: zie per bron tot wanneer je gegevens lopen; stuur bestanden via het deelmenu naar de app
- **Hoogteprofiel** per tocht (📈 in de pop-up): hoogte tegen afstand met de toppen erop; de kaart loopt mee
- **Beklommen toppen** (tab Kennis): bergtoppen uit OpenStreetMap waar je tochten langs kwamen, met hoogte, datum en aantal keer; ook als kaartlaag en achievements
- **Gebiedspagina** voor elk land, elke regio, provincie en gemeente (via Kennis of de zoekbalk): kaartje met je
  routes en bezochte deelgebieden, eerste/laatste keer, dagen, km per vervoer, je bezoeken per jaar en de deelgebieden
- **Zoeken** ("Wanneer was ik in…?"): zoek een plaats, regio, land of rit en open die dag op de kaart
- **Gebiedskennis** (tab 🎓 Kennis):
  - een score van 0 tot 100 per land, regio, provincie en gemeente: hoeveel je ervan zag, hoe lang en hoe vaak je er
    was, en hoe (lopen en fietsen tellen zwaarder dan erdoorheen rijden of vliegen). Van 🚄 Doorreiziger tot 🏡 Local
  - je **reizigersprofiel**: hoeveel tijd je in de stad, in dorpen, in de natuur, aan het water, in de bergen en ver
    van huis doorbrengt, met een cultuur-natuurmeter en een persona (bijv. "De Woudloper")
  - **straten ontdekken**: haal (met toestemming) de straten van een gemeente op uit het Nationaal Wegenbestand (PDOK; reserve: OpenStreetMap) en zie welk deel
    je al zag, ook als oranje/grijze lijnen op de kaart
  - **snelwegen en N-wegen**: per weg (A1 … A783, alle N-wegen) welk deel je al reed, totalen voor heel Nederland, en een
    kaartlaag met gereden wegen in rood (A) en geel (N) en de rest in grijs
  - **vergelijk met een vriend** via een korte code (alleen scores, geen plekken)
  - kaartlaag **Gebiedskennis**: gebieden gekleurd naar je score
- **Jouw jaar in beeld** (🎁 bij Statistieken): je jaar als slides in Wrapped-stijl, en als afbeelding om op te slaan of te delen
- **Reizen** (tab 🧳): je vakanties en uitstapjes worden automatisch herkend (minstens twee dagen ver van huis), met
  per reis een pagina: landen, kilometers per vervoermiddel, dag voor dag je ritten en foto's, en "Toon op de kaart"
- **3D-bogen** voor vluchten (✈️ bij Weergave): vluchten zweven als bogen door de lucht, op de platte kaart én de globe
- **Afspelen** (▶ in de pop-up van een rit): de rit of je hele dag als filmpje, met een gloeiend spoor en een camera
  die schuin meevliegt
- **Ritten bewerken** (✏️ in de tabel of op de kaart): vervoersmiddel en naam aanpassen, verbergen, samenvoegen met de
  volgende rit en alles weer terugdraaien. Je aanpassingen blijven staan als je opnieuw importeert
- Filters op jaar, vervoersmiddel en virtuele ritten (gelden voor dashboard én kaart)
- Demodata om alles uit te proberen zonder eigen export
- Licht en donker thema

## Zelf draaien

**Windows:** dubbelklik op **`start.bat`**. Die installeert wat nodig is en opent de app in je browser.
Laat het zwarte venster open zolang je de app gebruikt.

Of met de hand:

Je hebt [Node.js](https://nodejs.org) nodig (versie 20 of hoger).

```bash
npm install     # eenmalig: haalt de benodigde pakketten op
npm run dev     # start de app op http://localhost:5173
npm test        # draait de tests
npm run build   # maakt een versie om online te zetten (map dist/)
```

## Online zetten en op je telefoon gebruiken

De app kan ook als website online, zodat je hem op je telefoon kunt openen en als app op je beginscherm zet.
Hij werkt daarna ook zonder internet. Je gegevens gaan niet mee naar GitHub: die blijven in de browser van
elk apparaat.

1. **Pages aanzetten** (eenmalig): open de repo op github.com → **Settings** → **Pages** → bij *Build and
   deployment* kies je **Source: GitHub Actions**.
   - GitHub Pages werkt gratis bij een **openbare** repo. Voor een privé-repo heb je GitHub Pro nodig.
     De code bevat geen persoonlijke gegevens (je exports staan nooit in de repo), dus openbaar maken kan,
     via Settings → General → *Danger Zone* → *Change visibility*.
2. Bij elke push naar `main` bouwt GitHub de app en zet hem online (tabblad **Actions** laat de voortgang zien).
   Het adres is `https://<jouw-gebruikersnaam>.github.io/reizenanalyse/`.
3. **Op je telefoon**: open dat adres en kies *Toevoegen aan beginscherm* (iPhone: deelknop → *Zet op
   beginscherm*; Android/Chrome: menu → *App installeren*).
4. **Je gegevens meenemen**: elk apparaat (en elk adres) heeft zijn eigen opslag. Maak op je pc een back-up
   (*Gegevens importeren, back-up en opslag* → *Back-up maken*) en zet die op je telefoon terug met
   *Back-up terugzetten*.

## Je Strava-gegevens exporteren

strava.com → Instellingen → Mijn account → *Je account downloaden of verwijderen* → *Aan de slag* → *Archief aanvragen*. Je krijgt een mail met een zip. Sleep die in de app.

## Je Google Tijdlijn exporteren

Sinds 2024 staat je tijdlijn op je telefoon. Exporteer hem zo:

- **Android:** Instellingen → Locatie → Locatieservices → Tijdlijn → *Tijdlijngegevens exporteren*
- **iPhone:** Google Maps → je profielfoto → Je tijdlijn → ⋯ → Locatie- en privacyinstellingen → *Tijdlijngegevens exporteren*

Zet het JSON-bestand op je computer en sleep het in de app. Een nieuwe export vervangt de vorige.

## Je NS-reishistorie exporteren

- **Mijn NS:** log in op ns.nl → *Mijn NS* → *Reishistorie* → kies een periode → *Exporteren/Downloaden* (CSV).
- **ov-chipkaart.nl:** log in → *Reishistorie* → kies je kaart en periode → *Exporteren* (CSV).

Je kunt meerdere bestanden (bijv. per jaar) tegelijk in de app slepen. Dubbele reizen worden overgeslagen.

## Je Google Maps-geschiedenis exporteren

1. takeout.google.com → *Deselecteer alles* → vink **Mijn activiteit** aan.
2. *Alle activiteitsgegevens inbegrepen* → alleen **Maps**. *Meerdere indelingen* → Activiteitsrecords: **JSON**.
3. Optioneel ook **Maps** (voor je gelabelde plaatsen, zoals thuis en werk).
4. Sleep de zip(s) in de app.

## Je Polarsteps exporteren

In de Polarsteps-app of op polarsteps.com: **Instellingen → Account/Privacy → Download je gegevens**. Je krijgt een
e-mail met een zip. Sleep die zip in de app (of kies hem met "Bestanden kiezen"). Je stappen tellen mee als plekken waar
je was (alleen de stappen, niet de gevolgde route), en je beschrijvingen en foto's staan op de kaart (laag "Polarsteps"), bij de reis op het tabblad Reizen en op de
gebiedspagina.

## Je Google Foto's exporteren

1. Ga naar https://takeout.google.com en klik op *Deselecteer alles*.
2. Vink alleen **Google Foto's** aan, kies *Eenmalig exporteren*, bestandstype `.zip`.
3. Je krijgt een of meer zips (bij veel foto's in delen: `-001.zip`, `-002.zip`, …).
   **Selecteer of sleep alle delen tegelijk** in de app: een foto en zijn gegevens kunnen in verschillende delen zitten.

Uitpakken hoeft niet. De app leest alleen wat nodig is, ook uit zips van vele GB's.

## Projectstructuur

```
src/
  types.ts              Het Trip-datamodel (één verplaatsing, ongeacht de bron)
  modes.ts              Vervoersmiddelen: namen, vaste kleuren, CO₂ per km
  importers/strava.ts   Strava-export → Trips
  importers/google.ts   Google Tijdlijn-export → Trips, Visits en Routes
  importers/routes.ts   GPX-, TCX- en FIT-bestanden lezen
  importers/photos.ts   Google Foto's (Takeout) en EXIF uit losse foto's
  importers/ns.ts       NS- en OV-chipkaartexport (CSV), stations herkennen
  importers/tracks.ts   Komoot en andere routebestanden (GPX/TCX/FIT)
  importers/mapsActivity.ts  Google Maps-geschiedenis en gelabelde plaatsen
  mapsHistory.ts        Berekeningen voor het tabblad 🔎 Maps
  lib/plannedRoutes.ts  Aangevinkte Maps-routes omzetten naar ritten
  lib/geocode.ts        Adressen opzoeken (Nominatim)
  lib/manualRoutes.ts   Zelf ingetekende ritten
  ov.ts                 Berekeningen voor de OV-pagina
  importers/files.ts    Bestanden uit (grote) zips en mappen lezen
  lib/backup.ts         Back-up maken en terugzetten
  lib/geo.ts            Afstanden, vereenvoudigen van lijnen, vliegbogen
  components/MapView    De kaart (MapLibre, kaartstijl van CARTO/OpenStreetMap)
  achievements/         Gebieden opzoeken, tegels, alle achievement-regels
public/regions/         Grenzen van gemeenten, provincies en landen (compact, om op te zoeken)
public/regions/detail/  Gedetailleerde grenzen per land (om mooi te tekenen; alleen bezochte landen worden geladen)
scripts/build-regions-detail.py  Maakt public/regions/detail/ (vereist: pip install shapely)
scripts/build-regions.py  Maakt public/regions/ opnieuw (bijv. bij een nieuwe gemeentelijke indeling)
public/stations/        Stations en NS-tariefafstanden
public/rail/            Routeerbare spoornetten uit OpenStreetMap: Nederland (met stations) en de
                        hoofdlijnen van Midden-Europa (België/Frankrijk-noord t/m Polen, Denemarken-zuid t/m de Alpen)
scripts/build-rail.py   Maakt het Nederlandse spoornet opnieuw
scripts/build-rail-europe.py  Haalt en bouwt het Europese spoornet
scripts/build-stations.py Maakt public/stations/ opnieuw
  stats.ts              Alle berekeningen voor het dashboard
  db.ts                 Lokale opslag in de browser
  demo.ts               Nepdata om mee te testen
  components/           Grafieken, tabellen en importscherm
```

## Bronnen

- Plaatsen met inwonertal: [GeoNames](https://www.geonames.org/) (CC BY 4.0); kust en meren: Natural Earth (publiek domein). Opnieuw te bouwen met `scripts/build-geo.py`.
- Regio's buiten Europa: Natural Earth 1:10m admin-1, per land in `public/regions/admin1/` en `public/regions/detail/` (`scripts/build-regions-world.py`).
- Veerboten: © OpenStreetMap-bijdragers (ODbL), `scripts/build-ferries.py`; land en water voor bootroutes: Natural Earth, `scripts/build-seamask.py`.
- Snelwegen en N-wegen: Nationaal Wegenbestand (PDOK, CC0), opnieuw te bouwen met `scripts/build-motorways.py`.
- Straten (alleen als je ze ophaalt): Nationaal Wegenbestand van Rijkswaterstaat via PDOK (open data, CC0); als reserve © OpenStreetMap-bijdragers (ODbL) via de Overpass-API.

- Gemeente- en provinciegrenzen: CBS/PDOK, vereenvoudigd via [cartomap/nl](https://github.com/cartomap/nl) (opzoeken);
  gedetailleerde weergave uit OpenStreetMap (© OpenStreetMap-bijdragers, ODbL), gekoppeld via de CBS-gemeentecode
- Landsgrenzen en regio's: [Natural Earth](https://www.naturalearthdata.com) (publiek domein) om op te zoeken;
  weergave met [Eurostat GISCO](https://ec.europa.eu/eurostat/web/gisco) 1:1 miljoen (© EuroGeographics), waar de
  NUTS-indeling overeenkomt (o.a. DE, BE, FR, CH, AT, IT, ES, PL, CZ), anders Natural Earth 1:10m
- Spoornet: © OpenStreetMap-bijdragers (ODbL)
- Stations en tariefafstanden: [Rijden de Treinen](https://www.rijdendetreinen.nl/open-data) (CC BY 4.0)
- Kaart: © OpenStreetMap-bijdragers, © CARTO; luchtfoto's © Esri; terreinkaart © OpenTopoMap; hoogtedata Mapzen/AWS

## Plannen

1. ~~Fundament en Strava-import~~ ✅
2. ~~Statistiekendashboard~~ ✅
3. ~~Google Tijdlijn-import (vervoersmiddelen, bezochte plekken, ontdubbelen met Strava)~~ ✅
4. ~~Kaart met routes per vervoersmiddel~~ ✅
5. ~~Foto's met locatie~~ ✅ en Komoot
6. ~~Achievements: provincies, gemeenten, landen, tegels, mijlpalen~~ ✅
