import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { buildStationData, findStation, looksLikeNsCsv, normalizeStation, parseNsCsv, parseNsDateTime, railKm, type Station } from './ns'

const load = <T,>(f: string) => JSON.parse(readFileSync(new URL(`../../public/stations/${f}`, import.meta.url), 'utf8')) as T
const data = buildStationData(load<Station[]>('stations.json'), load<{ codes: string[]; te: number[][] }>('tariefafstanden.json'))

describe('stations herkennen', () => {
  it.each([
    ['Utrecht Centraal', 'UT'], ['Utrecht C.', 'UT'], ['utrecht centraal', 'UT'], ['Amsterdam C.', 'ASD'],
    ["'s-Hertogenbosch", 'HT'], ['Den Bosch', 'HT'], ['Den Haag HS', 'GV'], ['Den Haag Centraal', 'GVC'],
    ['Schiphol Airport', 'SHL'], ['Maastricht', 'MT'], ['Zwolle', 'ZL'], ['Hengelo', 'HGL'],
  ])('%s → %s', (name, code) => expect(findStation(name, data)?.code).toBe(code))
  it('bushaltes zijn geen station', () => {
    expect(findStation('Utrecht, Centraal Station', data)).toBeUndefined()
    expect(findStation('Amsterdam, Dam', data)).toBeUndefined()
  })
  it('normaliseert namen', () => expect(normalizeStation("'s-Hertogenbosch Oost")).toBe('s hertogenbosch oost'))
  it('spoorafstand uit de tarieftabel', () => {
    const r = railKm(data.byCode.get('UT')!, data.byCode.get('ASD')!, data)
    expect(r.tariff).toBe(true)
    expect(r.km).toBeGreaterThan(35)
    expect(r.km).toBeLessThan(45)
  })
})

describe('datums', () => {
  it('leest dd-mm-jjjj met losse tijd en jjjj-mm-dd', () => {
    expect(new Date(parseNsDateTime('08-01-2024', '08:12')).toString()).toContain('Jan 08 2024 08:12')
    expect(new Date(parseNsDateTime('2024-01-08', '17:05')).getHours()).toBe(17)
    expect(new Date(parseNsDateTime('8-1-24 06:30')).getHours()).toBe(6)
  })
})

describe('herkennen van het bestand', () => {
  it('NS/OV wel, Strava niet', () => {
    expect(looksLikeNsCsv('Datum;Check-in;Vertrek;Check-uit;Bestemming;Bedrag;Transactie;Klasse;Product;Opmerkingen;Naam;Kaartnummer')).toBe(true)
    expect(looksLikeNsCsv('Date,Check-in,Departure,Check-out,Destination,Amount,Transaction,Class,Product,Comments,Name,Card number')).toBe(true)
    expect(looksLikeNsCsv('Activity ID,Activity Date,Activity Name,Activity Type')).toBe(false)
  })
})

describe('parseNsCsv', () => {
  const NL = [
    'Datum;Check-in;Vertrek;Check-uit;Bestemming;Bedrag;Transactie;Klasse;Product;Opmerkingen;Naam;Kaartnummer',
    '08-01-2024;08:12;Utrecht Centraal;08:45;Amsterdam Centraal;€ 7,50;Reis;2;Dal Voordeel;;E. B.;3528 0000 0000 0000',
    '08-01-2024;17:30;Amsterdam Centraal;18:02;Utrecht Centraal;10,70;Reis;2;Dal Voordeel;;;',
    '09-01-2024;23:40;Utrecht Centraal;00:35;Zwolle;20,10;Reis;1;;;;',
    '10-01-2024;12:00;Utrecht, Centraal Station;12:15;Utrecht, Neude;1,40;Reis;;;;;',
    '11-01-2024;09:00;Utrecht Centraal;;;20,00;Check-in;2;;Niet uitgecheckt;;',
    '12-01-2024;;;;;;Saldo automatisch opgeladen;;;;;',
    '08-01-2024;08:12;Utrecht Centraal;08:45;Amsterdam Centraal;€ 7,50;Reis;2;Dal Voordeel;;;',
  ].join('\n')
  const r = parseNsCsv(NL, data)

  it('leest reizen, slaat opladen over en ontdubbelt', () => {
    expect(r.trips).toHaveLength(5)
    expect(r.skipped).toBe(1)
  })
  it('treinreis met stations, kosten, klasse en tariefafstand', () => {
    const t = r.trips[0]
    expect(t.mode).toBe('train')
    expect(t.name).toBe('Utrecht Centraal → Amsterdam Centraal')
    expect(t.ov).toMatchObject({ fromCode: 'UT', toCode: 'ASD', costEur: 7.5, travelClass: '2', product: 'Dal Voordeel', tariffDistance: true })
    expect(t.durationS).toBe(33 * 60)
    expect(t.startLat).toBeCloseTo(52.089, 2)
    expect(t.subtype).toBe('Trein · 2e klas')
  })
  it('over middernacht', () => expect(r.trips[2].durationS).toBe(55 * 60))
  it('bus/tram als ander vervoer zonder afstand', () => {
    expect(r.trips[3].mode).toBe('transit')
    expect(r.trips[3].distanceM).toBe(0)
    expect(r.trips[3].ov?.costEur).toBe(1.4)
  })
  it('vergeten uit te checken', () => {
    expect(r.trips[4].ov?.missedCheckout).toBe(true)
    expect(r.trips[4].ov?.costEur).toBe(20)
  })

  it('Engelse export met komma’s', () => {
    const EN = [
      'Date,Check-in,Departure,Check-out,Destination,Amount,Transaction,Class,Product,Comments,Name,Card number',
      '2024-03-05,07:01,Den Haag Centraal,07:58,Eindhoven Centraal,"18,40",Journey,2,,,,',
    ].join('\n')
    const t = parseNsCsv(EN, data).trips[0]
    expect(t.ov).toMatchObject({ fromCode: 'GVC', toCode: 'EHV', costEur: 18.4 })
  })
  it('duidelijke fout bij een ander bestand', () => {
    expect(() => parseNsCsv('foo;bar\n1;2', data)).toThrow(/Gevonden kolommen: foo, bar/)
  })
})

describe('andere opbouw van de export', () => {
  const H = 'Datum;Check-in;Vertrek;Check-uit;Bestemming;Bedrag;Transactie;Klasse;Product;Opmerkingen;Naam;Kaartnummer'

  it('aparte check-in- en check-uitregels worden één reis, geen vergeten uitcheck', () => {
    const r = parseNsCsv([H,
      '08-01-2024;08:12;Utrecht Centraal;;;;Check-in;2;;;;',
      '08-01-2024;08:12;Utrecht Centraal;08:45;Amsterdam Centraal;7,50;Check-uit;2;;;;',
      '08-01-2024;17:30;Amsterdam Centraal;;;;Check-in;2;;;;',
      '08-01-2024;17:30;Amsterdam Centraal;18:02;Utrecht Centraal;10,70;Check-uit;2;;;;',
    ].join('\n'), data)
    expect(r.trips).toHaveLength(2)
    expect(r.trips.every((t) => !t.ov?.missedCheckout)).toBe(true)
    expect(r.trips[0].durationS).toBe(33 * 60)
  })

  it('check-uitregel met alleen de uitchecktijd: inchecktijd uit de check-inregel', () => {
    const r = parseNsCsv([H,
      '08-01-2024;08:12;Utrecht Centraal;;;;Check-in;2;;;;',
      '08-01-2024;;Utrecht Centraal;08:45;Amsterdam Centraal;7,50;Check-uit;2;;;;',
    ].join('\n'), data)
    expect(r.trips).toHaveLength(1)
    expect(new Date(r.trips[0].start).getHours()).toBe(8)
    expect(r.trips[0].durationS).toBe(33 * 60)
  })

  it('losse check-in zonder reis en zonder melding: overslaan, niet als vergeten tellen', () => {
    const r = parseNsCsv([H, '08-01-2024;08:12;Utrecht Centraal;;;;Check-in;2;;;;'].join('\n'), data)
    expect(r.trips).toHaveLength(0)
    expect(r.skipped).toBe(1)
  })

  it('tijdkolommen met onbekende namen worden aan de inhoud herkend', () => {
    const r = parseNsCsv([
      'Datum;Tijd A;Vertrek;Tijd B;Bestemming;Bedrag',
      '08-01-2024;08:12;Utrecht Centraal;08:45;Amsterdam Centraal;7,50',
      '09-01-2024;07:50;Utrecht Centraal;08:22;Amsterdam Centraal;7,50',
      '09-01-2024;17:10;Amsterdam Centraal;17:44;Utrecht Centraal;7,50',
    ].join('\n'), data)
    expect(r.columns).toMatchObject({ checkin: 'Tijd A', checkout: 'Tijd B' })
    expect(r.trips[0].durationS).toBe(33 * 60)
  })

  it('woorden in de kolomnaam: "Inchecktijd" en "Uitchecken om"', () => {
    const r = parseNsCsv([
      'Reisdatum;Inchecktijd;Vertrekstation;Uitchecken om;Aankomststation;Kosten (€)',
      '08-01-2024;08:12;Utrecht Centraal;08:45;Amsterdam Centraal;7,50',
    ].join('\n'), data)
    expect(r.trips[0].durationS).toBe(33 * 60)
    expect(r.trips[0].ov?.costEur).toBe(7.5)
  })

  it('zonder tijden: reistijd onbekend (0), niet 13 uur', () => {
    const r = parseNsCsv(['Datum;Vertrek;Bestemming', '08-01-2024;Utrecht Centraal;Amsterdam Centraal'].join('\n'), data)
    expect(r.trips[0].durationS).toBe(0)
  })
})
