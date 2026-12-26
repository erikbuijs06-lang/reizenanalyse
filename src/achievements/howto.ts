/**
 * Uitleg per prestatie (reeks of losse badge): wat je moet doen, wat er meetelt, en een tip.
 * `go` is een plek in de app waar je meteen verder kunt.
 */
export type HowGo = 'knowledge' | 'motorways' | 'tiles' | 'regions' | 'import' | 'trips'
export interface How { wat: string; telt: string; tip?: string; go?: HowGo; goLabel?: string }

const AREA = 'Een gebied telt zodra je er volgens je gegevens bent geweest: een route erdoorheen (lopend, fietsend, met de auto, trein of boot), een bezoek in je Google Tijdlijn, of een foto met locatie. Bij een vlucht tellen alleen de plekken waar je vertrekt en landt.'
const OWN = 'Alleen ritten op eigen kracht tellen: fietsen, wandelen en hardlopen. Klopt het vervoer van een rit niet, pas het dan aan met ✏️ in de rittentabel of op de kaart.'
const KNOW = 'De kennisscore (0–100) staat bij Ontdekken → "Hoe goed ken je…". Hij wordt hoger naarmate je meer van het gebied zag, er langer en vaker was, en hoe je er was: lopen en fietsen tellen zwaarder dan erdoorheen rijden.'
const ROADS = 'Een stuk weg telt als je er met de auto of bus langs kwam. De app legt je ritten daarvoor over de echte weg; dat gebeurt alleen als je "wegen zoeken" hebt aangezet (de app vraagt dat op de kaart).'
const PEAK = 'Een top telt als je tijdens een wandeling, fietstocht of hardlooprondje binnen ±60 m van de top kwam. De toppen komen uit OpenStreetMap: haal ze eerst op bij Ontdekken → "Beklommen toppen".'
const OV = 'Komt uit je reizen met de OV-chipkaart of NS-app (importeer je reishistorie via ＋ Gegevens).'
const DIST = 'Alle ritten met dit vervoer tellen bij elkaar op, uit al je bronnen (een rit die in twee bronnen staat telt één keer). Klopt het vervoer van een rit niet, pas het dan aan met ✏️ in de rittentabel of op de kaart.'

export const HOWTO: Record<string, How> = {
  // ---------- Gebieden ----------
  prov: { wat: 'Kom in zoveel mogelijk van de 12 Nederlandse provincies.', telt: AREA, tip: 'Op de kaart (laag "Gebieden") zie je meteen welke provincies je nog mist.', go: 'regions', goLabel: 'Kaart met gebieden' },
  gem: { wat: 'Kom in zoveel mogelijk van de 342 Nederlandse gemeenten.', telt: AREA, tip: 'Onderaan deze pagina staat per provincie hoeveel gemeenten je hebt; op de kaart (laag "Gebieden") zie je welke je mist.', go: 'regions', goLabel: 'Kaart met gebieden' },
  land: { wat: 'Bezoek zoveel mogelijk landen.', telt: AREA },
  cont: { wat: 'Bezoek verschillende werelddelen (Europa, Azië, Afrika, Noord- en Zuid-Amerika, Oceanië).', telt: AREA },
  admin1: { wat: 'Kom in regio\'s in andere landen: Duitse deelstaten, Belgische provincies, Franse departementen, Zwitserse kantons enzovoort.', telt: AREA, go: 'regions', goLabel: 'Kaart met gebieden' },
  'admin1-all': { wat: 'Kom in álle regio\'s van dit land.', telt: AREA, tip: 'Op de kaart (laag "Gebieden") zie je welke regio\'s je nog mist.', go: 'regions', goLabel: 'Kaart met gebieden' },
  'admin1-fr': { wat: 'Kom in 25 verschillende Franse departementen.', telt: AREA, go: 'regions', goLabel: 'Kaart met gebieden' },
  'admin1-fr-regions': { wat: 'Kom in alle 13 regio\'s van Frankrijk (op het vasteland en Corsica): Bretagne, Normandië, Occitanië enzovoort.', telt: AREA, go: 'regions', goLabel: 'Kaart met gebieden' },
  wadden: { wat: 'Zet voet op alle vijf de Waddeneilanden: Texel, Vlieland, Terschelling, Ameland en Schiermonnikoog.', telt: AREA },
  'prov-fiets': { wat: 'Fiets in alle 12 provincies: in elke provincie minstens één fietsrit (of een deel ervan).', telt: 'Alleen ritten met vervoer "Fietsen" tellen, en alleen waar de route echt door de provincie gaat.' },
  'prov-compleet': { wat: 'Kom in álle gemeenten van één provincie, bijvoorbeeld alle 26 gemeenten van Utrecht.', telt: AREA, tip: 'Onderaan deze pagina zie je per provincie hoeveel gemeenten je al hebt.' },
  kenner: { wat: 'Word "Kenner" van gebieden: haal er een kennisscore van 45 of hoger.', telt: KNOW, go: 'knowledge', goLabel: 'Naar je kennisscores' },
  local: { wat: 'Word "Local" van gebieden: haal er een kennisscore van 85 of hoger. Dat lukt meestal alleen waar je woont of heel vaak komt.', telt: KNOW, go: 'knowledge', goLabel: 'Naar je kennisscores' },
  abroad: { wat: 'Leer een land buiten Nederland echt kennen: haal er een hoge kennisscore.', telt: KNOW, tip: 'Een langere vakantie waarin je veel wandelt en fietst helpt het meest.', go: 'knowledge', goLabel: 'Naar je kennisscores' },
  straten: { wat: 'Kom door een deel van alle straten in een gemeente.', telt: 'Haal eerst de straten van een gemeente op bij Ontdekken → "Straten ontdekken". Een straat telt als je erdoor fietste, liep of reed.', go: 'knowledge', goLabel: 'Naar straten ontdekken' },

  // ---------- Afstand ----------
  'km-cycling': { wat: 'Fiets in totaal zoveel kilometer.', telt: DIST },
  'km-walking': { wat: 'Wandel in totaal zoveel kilometer.', telt: DIST },
  'km-running': { wat: 'Ren in totaal zoveel kilometer.', telt: DIST },
  'km-train': { wat: 'Reis in totaal zoveel kilometer met de trein.', telt: DIST },
  'km-flight': { wat: 'Vlieg in totaal zoveel kilometer.', telt: DIST },
  'km-all': { wat: 'Leg in totaal zoveel kilometer af, met alles samen.', telt: DIST },
  'km-human-earth': { wat: 'Fiets, wandel en ren samen 40.075 km: de omtrek van de aarde.', telt: OWN },
  snelweg: { wat: 'Rij een steeds groter deel van alle Nederlandse snelwegen (A-wegen).', telt: ROADS, go: 'motorways', goLabel: 'Kaart met snelwegen' },
  nweg: { wat: 'Rij een steeds groter deel van alle Nederlandse N-wegen.', telt: ROADS, go: 'motorways', goLabel: 'Kaart met N-wegen' },
  'snelweg-af': { wat: 'Rij complete snelwegen: minstens 90% van de hele weg.', telt: ROADS, tip: 'Bij Ontdekken → "Snelwegen en N-wegen" zie je per weg hoeveel procent je hebt.', go: 'motorways', goLabel: 'Kaart met snelwegen' },

  // ---------- Prestaties ----------
  ride: { wat: 'Maak één fietsrit van minstens zoveel kilometer.', telt: 'Per losse rit, niet opgeteld. Is één tocht in twee stukken opgeslagen (bijvoorbeeld door een pauze)? Voeg ze samen met ✏️ → "Samenvoegen met volgende".', go: 'trips', goLabel: 'Naar je ritten' },
  run: { wat: 'Ren één keer minstens zoveel kilometer.', telt: 'Per losse activiteit, niet opgeteld. Twee stukken van één loop kun je samenvoegen met ✏️ → "Samenvoegen met volgende".', go: 'trips', goLabel: 'Naar je ritten' },
  walk: { wat: 'Wandel één keer minstens zoveel kilometer.', telt: 'Per losse wandeling, niet opgeteld. Twee stukken van één tocht kun je samenvoegen met ✏️ → "Samenvoegen met volgende".', go: 'trips', goLabel: 'Naar je ritten' },
  climb: { wat: 'Klim zoveel hoogtemeters in één activiteit (één rit, wandeling of loop).', telt: 'Hoogtemeters uit Strava, Komoot of je GPS-bestanden; anders geschat uit het terrein (te zien als "≈" in de rittentabel).' },
  hm: { wat: 'Klim in totaal zoveel hoogtemeters, alle activiteiten samen.', telt: 'Hoogtemeters uit Strava, Komoot of je GPS-bestanden; anders geschat uit het terrein (te zien als "≈" in de rittentabel).' },
  day: { wat: 'Leg op één dag zoveel kilometer af, met alle vervoer samen (ook vliegen en trein).', telt: 'Alles wat je op die kalenderdag aflegde telt op. Een vakantiedag met een lange autorit of vlucht is de snelste manier.' },
  toppen: { wat: 'Beklim verschillende bergtoppen.', telt: PEAK, go: 'knowledge', goLabel: 'Naar beklommen toppen' },
  'hoogste-top': { wat: 'Sta op een top die minstens zo hoog is.', telt: PEAK, go: 'knowledge', goLabel: 'Naar beklommen toppen' },

  // ---------- Gewoontes ----------
  streak: { wat: 'Fiets, wandel of ren zoveel dagen achter elkaar: elke dag minstens één activiteit.', telt: OWN },
  early: { wat: 'Begin een fietstocht, wandeling of hardlooprondje vóór 6:00 uur \'s ochtends.', telt: OWN },
  late: { wat: 'Begin een fietstocht, wandeling of hardlooprondje na 23:00 uur.', telt: OWN },
  'all-months': { wat: 'Wees in één kalenderjaar elke maand minstens één keer actief op eigen kracht. De voortgang toont je beste jaar.', telt: OWN },
  'all-modes': { wat: 'Gebruik zes verschillende soorten vervoer, bijvoorbeeld fiets, lopen, auto, trein, bus en vliegtuig.', telt: 'Elk vervoermiddel telt zodra je er één rit mee hebt (behalve "Overig").' },

  // ---------- OV ----------
  stations: { wat: 'Check in of uit op zoveel verschillende Nederlandse stations.', telt: OV, go: 'import', goLabel: 'Gegevens toevoegen' },
  'ov-capitals': { wat: 'Reis met de trein naar alle 12 provinciehoofdsteden (Groningen, Leeuwarden, Assen, Zwolle, Lelystad, Arnhem, Utrecht, Haarlem, Den Haag, Middelburg, ’s-Hertogenbosch en Maastricht).', telt: OV },
  'ov-foreign': { wat: 'Reis met de trein naar een station in het buitenland.', telt: OV },
  'ov-early': { wat: 'Check in voor een trein vóór 6:00 uur \'s ochtends.', telt: OV },
  'ov-regular': { wat: 'Reis 100 keer hetzelfde traject (heen en terug tellen allebei).', telt: OV },
  'ov-checkout': { wat: 'Maak 100 OV-reizen zonder één keer te vergeten uit te checken.', telt: `${OV} Eén keer vergeten zet de teller terug op nul.` },

  // ---------- Tegels ----------
  tiles: { wat: 'Kom in zoveel mogelijk "tegels": de kaart is verdeeld in vakjes van ongeveer 1,5 bij 1,5 km. Elk vakje waar je doorheen komt, telt één keer.', telt: OWN, tip: 'Zet op de kaart de laag "Tegels" aan: dan zie je welke vakjes je hebt en waar nog gaten zitten.', go: 'tiles', goLabel: 'Kaart met tegels' },
  square: { wat: 'Maak een zo groot mogelijk aaneengesloten vierkant van tegels: in een blok van n bij n vakjes moet je in álle vakjes geweest zijn.', telt: OWN, tip: 'Zet op de kaart de laag "Tegels" aan en zoek de gaten rond je huis: vaak is één ritje genoeg voor een groter vierkant.', go: 'tiles', goLabel: 'Kaart met tegels' },
}

/** Uitleg bij een reeks of badge; voor regio-badges per land de algemene uitleg. */
export function howFor(key: string): How | undefined {
  if (HOWTO[key]) return HOWTO[key]
  if (key.startsWith('admin1-all-')) return HOWTO['admin1-all']
  if (key.startsWith('km-')) return HOWTO['km-all']
  return undefined
}
