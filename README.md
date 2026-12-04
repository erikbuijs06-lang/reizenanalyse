# 🗺️ Mijn Reizen

Een persoonlijke webapp die laat zien **waar je allemaal bent geweest en hoe**: met de fiets, lopend, met de trein, het vliegtuig, enzovoort. De gegevens komen uit Strava, Google Tijdlijn, Komoot en je foto's.

**Privacy:** alles draait in je eigen browser. Je bestanden worden lokaal ingelezen en opgeslagen (IndexedDB) en gaan nergens naartoe.

## Wat het nu kan

- Strava-export importeren (de hele `.zip` of alleen `activities.csv`, Engels of Nederlands)
- Statistiekendashboard:
  - totalen: afstand, tijd, activiteiten, hoogtemeters, bespaarde CO₂
  - kilometers per maand of jaar, per vervoersmiddel
  - verdeling per vervoersmiddel (km, tijd, aantal)
  - wanneer je onderweg bent (weekdag × uur)
  - jaren met elkaar vergelijken
  - records per vervoersmiddel, drukste dag, langste reeks
  - tabel met alle activiteiten
- Filters op jaar, vervoersmiddel en virtuele ritten
- Demodata om alles uit te proberen zonder eigen export
- Licht en donker thema

## Zelf draaien

Je hebt [Node.js](https://nodejs.org) nodig (versie 20 of hoger).

```bash
npm install     # eenmalig: haalt de benodigde pakketten op
npm run dev     # start de app op http://localhost:5173
npm test        # draait de tests
npm run build   # maakt een versie om online te zetten (map dist/)
```

## Je Strava-gegevens exporteren

strava.com → Instellingen → Mijn account → *Je account downloaden of verwijderen* → *Aan de slag* → *Archief aanvragen*. Je krijgt een mail met een zip. Sleep die in de app.

## Projectstructuur

```
src/
  types.ts              Het Trip-datamodel (één verplaatsing, ongeacht de bron)
  modes.ts              Vervoersmiddelen: namen, vaste kleuren, CO₂ per km
  importers/strava.ts   Strava-export → Trips
  stats.ts              Alle berekeningen voor het dashboard
  db.ts                 Lokale opslag in de browser
  demo.ts               Nepdata om mee te testen
  components/           Grafieken, tabellen en importscherm
```

## Plannen

1. ~~Fundament en Strava-import~~ ✅
2. ~~Statistiekendashboard~~ ✅
3. Google Tijdlijn-import (vervoersmiddelen, bezochte plekken, ontdubbelen met Strava)
4. Kaart met routes per vervoersmiddel
5. Foto's met locatie en Komoot
6. Achievements: provincies, gemeenten, landen, tegels, mijlpalen
