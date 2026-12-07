import { describe, expect, it } from 'vitest'
import { lineLengthM, segment } from './manualRoutes'

describe('rit intekenen', () => {
  it('vliegen: een boog, boot: recht', async () => {
    const arc = await segment('flight', [4.76, 52.31], [2.08, 41.30], true)
    expect(arc.length).toBeGreaterThan(10)
    expect(await segment('water', [5, 52], [5.1, 52.1], true)).toEqual([[5, 52], [5.1, 52.1]])
  })
  it('zonder wegen volgen: recht', async () => {
    expect(await segment('car', [5, 52], [5.1, 52.1], false)).toEqual([[5, 52], [5.1, 52.1]])
  })
  it('auto volgt de weg (routeserver), en valt terug op recht als die faalt', async () => {
    const road = [[5, 52], [5.05, 52.02], [5.1, 52.1]]
    const ok = (async (u: string) => { expect(u).toContain('routed-car'); return new Response(JSON.stringify({ code: 'Ok', routes: [{ geometry: { coordinates: road } }] })) }) as unknown as typeof fetch
    expect(await segment('car', [5, 52], [5.1, 52.1], true, ok)).toEqual(road)
    const fail = (async () => { throw new Error('offline') }) as unknown as typeof fetch
    expect(await segment('cycling', [5, 52], [5.1, 52.1], true, fail)).toEqual([[5, 52], [5.1, 52.1]])
  }, 10000)
  it('lengte van een lijn', () => expect(lineLengthM([[5, 52], [5, 52.1], [5.1, 52.1]]) / 1000).toBeCloseTo(17.98, 0))
})
