import { describe, expect, it } from 'vitest'
import { cleanPath, pathLengthM, removeLoops } from './pathclean'

describe('uitschieters weghalen', () => {
  it('haalt een piek weg', () => {
    const path: [number, number][] = [[5.30, 51.90], [5.301, 51.901], [5.40, 51.80], [5.302, 51.902], [5.303, 51.903]]
    expect(cleanPath(path)).toEqual([[5.30, 51.90], [5.301, 51.901], [5.302, 51.902], [5.303, 51.903]])
  })
  it('haalt meerdere pieken weg, ook vlak na elkaar', () => {
    const path: [number, number][] = [[5.30, 51.90], [5.50, 51.70], [5.301, 51.901], [5.10, 52.10], [5.302, 51.902]]
    expect(cleanPath(path)).toEqual([[5.30, 51.90], [5.301, 51.901], [5.302, 51.902]])
  })
  it('laat een echte route met bochten staan', () => {
    const route: [number, number][] = [[5.0, 52.0], [5.05, 52.02], [5.10, 52.0], [5.15, 52.03], [5.2, 52.0]]
    expect(cleanPath(route)).toEqual(route)
  })
  it('laat het keerpunt van een rondrit staan', () => {
    const round: [number, number][] = [[5.12, 52.09], [5.2, 52.15], [5.3, 52.0], [5.12, 52.09]]
    expect(cleanPath(round)).toEqual(round)
  })
  it('laat een heen-en-terug-rit staan als het eind ook ver weg is', () => {
    const route: [number, number][] = [[5.0, 52.0], [5.1, 52.0], [5.2, 52.0]]
    expect(cleanPath(route)).toEqual(route)
  })
  it('lengte', () => expect(pathLengthM([[5.0, 52.0], [5.0, 52.1]]) / 1000).toBeCloseTo(11.1, 0))
})

describe('lusjes weghalen', () => {
  it('knipt een heen-en-terug-haakje uit een route', () => {
    // oost → 1,5 km noord (zijlijn) → terug → verder oost
    const route: [number, number][] = [[5.0, 52.0], [5.05, 52.0], [5.0501, 52.007], [5.0502, 52.0135], [5.0503, 52.007], [5.0504, 52.0003], [5.1, 52.0]]
    const r = removeLoops(route)
    expect(r).toEqual([[5.0, 52.0], [5.05, 52.0], [5.0504, 52.0003], [5.1, 52.0]])
  })
  it('laat een echte bocht staan', () => {
    const route: [number, number][] = [[5.0, 52.0], [5.05, 52.02], [5.10, 52.0], [5.15, 52.03]]
    expect(removeLoops(route)).toEqual(route)
  })
})
