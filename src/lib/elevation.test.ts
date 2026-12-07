import { describe, expect, it } from 'vitest'
import { climbForLine, climbFromProfile, decodeTerrarium, elevationAt, samplePoints } from './elevation'

describe('hoogtemeters', () => {
  it('terrarium-kleur naar hoogte', () => {
    expect(decodeTerrarium(128, 0, 0)).toBe(0) // zeeniveau
    expect(decodeTerrarium(128, 100, 128)).toBe(100.5)
    expect(decodeTerrarium(127, 250, 0)).toBe(-6) // onder zeeniveau (polder)
  })
  it('punten om de ±60 m', () => {
    const pts = samplePoints([[5.0, 52.0], [5.0, 52.01]]) // ±1,1 km
    expect(pts.length).toBeGreaterThanOrEqual(18)
    expect(pts.length).toBeLessThanOrEqual(21)
  })
  it('klimmen optellen, ruis negeren', () => {
    // vlak met wat ruis (±1 m): geen hoogtemeters
    expect(climbFromProfile([0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0])).toBe(0)
    // heuvel van 50 m op en af: 50 m geklommen (na gladstrijken iets minder)
    const hill = [...Array.from({ length: 20 }, (_, i) => i * 2.5), ...Array.from({ length: 20 }, (_, i) => 50 - i * 2.5)]
    expect(climbFromProfile(hill)).toBeGreaterThan(40)
    expect(climbFromProfile(hill)).toBeLessThanOrEqual(50)
    // twee heuvels
    expect(climbFromProfile([...hill, ...hill])).toBeGreaterThan(85)
  })
  it('hoogte opzoeken in een tegel en voor een hele lijn', async () => {
    // Nep-tegel: hoogte loopt op van west (0 m) naar oost (255 m)
    const tile = async () => {
      const d = new Uint8ClampedArray(256 * 256 * 4)
      for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const i = (y * 256 + x) * 4; d[i] = 128; d[i + 1] = x; d[i + 2] = 0 }
      return d
    }
    const h = await elevationAt(5.0, 52.0, tile)
    expect(h).toBeGreaterThanOrEqual(0)
    expect(h).toBeLessThan(256)
    // Van west naar oost binnen één tegel: alleen omhoog
    const climb = await climbForLine([[5.0, 52.05], [5.07, 52.05]], tile)
    expect(climb).toBeGreaterThan(50)
    expect(await climbForLine([[5.0, 52.05], [5.07, 52.05]], async () => null)).toBeUndefined()
  })
})
