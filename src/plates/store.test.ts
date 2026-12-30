import { describe, expect, it } from 'vitest'
import { compare, makeSighting, readShareCode, shareCode, summarize } from './store'

describe('nummerborden bijhouden', () => {
  it('telt per land en regio', () => {
    const s = summarize([makeSighting('D', 'm', 1), makeSighting('D', 'M', 2), makeSighting('D', 'hh', 3), makeSighting('B', '', 4), makeSighting('GB', 'LA', 5)])
    expect(s.get('D')!.count).toBe(3)
    expect(s.get('D')!.regions.get('M')!.count).toBe(2)
    expect(s.get('B')!.regions.size).toBe(0)
    expect([...s.get('UK')!.regions.keys()]).toEqual(['L'])
  })
  it('vergelijkcode heen en terug, en vergelijken', () => {
    const mine = summarize([makeSighting('D', 'M'), makeSighting('D', 'HH'), makeSighting('F', '75')])
    const code = shareCode('Erik', mine)
    expect(code.startsWith('NB1.')).toBe(true)
    const back = readShareCode(`Hier is mijn code: ${code} !`)!
    expect(back).toEqual({ name: 'Erik', countries: { D: ['HH', 'M'], F: ['75'] } })
    const rows = compare(back, { name: 'Sam', countries: { D: ['M', 'B'], PL: [] } })
    const d = rows.find((r) => r.code === 'D')!
    expect(d).toMatchObject({ mine: 2, theirs: 2, both: 1, onlyMine: ['HH'], onlyTheirs: ['B'] })
    expect(rows.find((r) => r.code === 'PL')).toMatchObject({ mineHas: false, theirsHas: true })
    expect(readShareCode('onzin')).toBeUndefined()
  })
})

import { areaState } from './map'
describe('kaart', () => {
  it('gebied: niets, deels of helemaal', () => {
    const s = summarize([makeSighting('D', 'RO'), makeSighting('D', 'M')]).get('D')
    expect(areaState(['RO', 'AIB', 'WS'], s)).toBe(1)
    expect(areaState(['M'], s)).toBe(2)
    expect(areaState(['HH'], s)).toBe(0)
  })
})

import { scoreboard, inRound, type PlateRound } from './store'
describe('vakantierondes', () => {
  const round: PlateRound = { id: 'r', name: 'Zomer', from: 100, to: 200, players: ['Erik', 'Sanne'] }
  const s = (at: number, country: string, region: string, player?: string) => ({ ...makeSighting(country, region, at), player })
  it('alleen de periode van de ronde telt', () => {
    expect(inRound({ at: 150 }, round)).toBe(true)
    expect(inRound({ at: 250 }, round)).toBe(false)
    expect(inRound({ at: 250 }, { from: 100 })).toBe(true)
  })
  it('wie hem als eerste zag krijgt het punt', () => {
    const list = [s(50, 'D', 'M', 'Sanne'), s(110, 'D', 'M', 'Erik'), s(120, 'D', 'M', 'Sanne'), s(130, 'B', '', 'Sanne'), s(140, 'D', 'HH', 'Erik'), s(300, 'D', 'K', 'Sanne')]
    const b = scoreboard(list, round)
    expect(b.map((x) => [x.player, x.points, x.sightings])).toEqual([['Erik', 2, 2], ['Sanne', 1, 2]])
  })
  it('vergelijkcode met periode', () => {
    const code = shareCode('Sanne', summarize([makeSighting('D', 'M', 150)]), { name: 'Zomer', from: 100, to: 200 })
    expect(readShareCode(code)?.round).toEqual({ name: 'Zomer', from: 100, to: 200 })
  })
})

import { codeFromLink, friendId, shareLink } from './store'
describe('stand delen via een link', () => {
  it('link heen en terug, met tijdstip', () => {
    const code = shareCode('Sam', summarize([makeSighting('D', 'M')]), { name: 'Zomer', from: 100 }, 12345)
    const link = shareLink(code, 'https://voorbeeld.nl/reizenanalyse/#oud')
    expect(link).toBe(`https://voorbeeld.nl/reizenanalyse/#nb=${code}`)
    const back = readShareCode(codeFromLink(`Kijk! ${link}`)!)!
    expect(back.updatedAt).toBe(12345)
    expect(friendId(back)).toBe('sam|100')
  })
})

describe('Corsica', () => {
  it('2 en 20 tonen 2A en 2B vooraan; 2B is een exacte code', async () => {
    const { COUNTRIES, lookupRegion } = await import('./data')
    const f = COUNTRIES.find((c) => c.code === 'F')!
    expect(lookupRegion(f, '2').matches.slice(0, 2).map((r) => r.code)).toEqual(['2A', '2B'])
    expect(lookupRegion(f, '20').matches.map((r) => r.code)).toEqual(['2A', '2B'])
    expect(lookupRegion(f, '2b').exact?.name).toBe('Haute-Corse')
  })
})

describe('regiocodes', () => {
  it('elke code komt per land maar één keer voor (L in Duitsland)', async () => {
    const { COUNTRIES, lookupRegion } = await import('./data')
    for (const c of COUNTRIES) if (c.regions) expect(new Set(c.regions.map((r) => r.code)).size, c.code).toBe(c.regions.length)
    const d = COUNTRIES.find((c) => c.code === 'D')!
    expect(lookupRegion(d, 'L').exact?.name).toMatch(/^Leipzig/)
  })
})

describe('doorgeven aan een meerijder', () => {
  it('codeert land, regio en tijd (op de minuut) en voegt niets dubbel toe', async () => {
    const { giftCode, readGiftCode, giftToAdd } = await import('./store')
    const t = Date.UTC(2026, 7, 3, 9, 0)
    const list = [makeSighting('D', 'M', t), makeSighting('D', 'HH', t + 3600000), makeSighting('F', '2B', t + 7200000), makeSighting('B', '', t + 7320000)]
    const g = readGiftCode(giftCode('Erik', list))!
    expect(g.name).toBe('Erik')
    expect(g.sightings.map((s) => `${s.country}${s.region ?? ''}@${s.at - t}`)).toEqual(['DM@0', 'DHH@3600000', 'F2B@7200000', 'B@7320000'])
    // Ontvanger had HH zelf al rond hetzelfde moment
    const mine = [makeSighting('D', 'HH', t + 3600000 + 5 * 60000)]
    const add = giftToAdd(g, mine)
    expect(add.map((s) => s.region ?? s.country)).toEqual(['M', '2B', 'B'])
    // Dezelfde link nog eens: niets nieuws
    expect(giftToAdd(g, [...mine, ...add])).toEqual([])
    expect(add.every((s) => s.lat === undefined && s.player === undefined)).toBe(true)
  })
  it('een gewone vergelijkcode is geen cadeau en andersom', async () => {
    const { giftCode, readGiftCode } = await import('./store')
    expect(readGiftCode(shareCode('Erik', summarize([makeSighting('D', 'M')])))).toBeUndefined()
    expect(readShareCode(giftCode('Erik', [makeSighting('D', 'M')]))).toBeUndefined()
  })
})
