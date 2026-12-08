import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { decodeRoads, roadCoverage } from './motorways'

const net = decodeRoads(JSON.parse(readFileSync(new URL('../../public/roads/nl-wegen.json', import.meta.url), 'utf8')))

describe('snelwegen en N-wegen', () => {
  it('het wegennet heeft realistische lengtes', () => {
    const r = roadCoverage(net, [])
    // Rijkswegen ±3000 km (één rijbaan), N-wegen ruim 7000 km
    expect(r.totals.A.totalM / 1000).toBeGreaterThan(2000)
    expect(r.totals.A.totalM / 1000).toBeLessThan(4500)
    expect(r.totals.N.totalM / 1000).toBeGreaterThan(5000)
    const a2 = r.roads.find((x) => x.n === 'A2')!
    expect(a2.totalM / 1000).toBeGreaterThan(180)
    expect(a2.totalM / 1000).toBeLessThan(260)
  })
  it('een rit over (een deel van) de A12 telt alleen dat deel', () => {
    const a12 = net.roads.find((x) => x.n === 'A12')!
    const longest = [...a12.lines].sort((a, b) => b.length - a.length)[0]
    const half = longest.slice(0, Math.floor(longest.length / 4) * 2)
    const r = roadCoverage({ roads: [a12] }, [{ c: half.map((v, i) => (i % 2 ? v + 0.0002 : v)), t: 1000 }])
    const cov = r.roads[0].seenM / r.roads[0].totalM
    expect(cov).toBeGreaterThan(0.2)
    expect(cov).toBeLessThan(0.8)
    expect(r.roads[0].first).toBe(1000)
    expect(r.lines.some((l) => l.seen) && r.lines.some((l) => !l.seen)).toBe(true)
  })
})
