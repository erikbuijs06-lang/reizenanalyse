import { describe, expect, it } from 'vitest'
import { groupSeries, seriesOf, tiers } from './tiers'
import type { Achievement } from './compute'

const A = (id: string, target: number, achieved = false, series?: string): Achievement => ({ id, series, category: 'Gebieden', icon: '🏘️', title: id, description: '', achieved, progress: { current: 0, target } })

describe('tiers', () => {
  it('groepeert reeksen', () => {
    expect(seriesOf('gem-25')).toBe('gem')
    expect(seriesOf('km-cycling-1000')).toBe('km-cycling')
    expect(seriesOf('wadden')).toBe('wadden')
  })
  it('loopt op van brons naar diamant', () => {
    const t = tiers([A('gem-25', 25), A('gem-50', 50), A('gem-100', 100), A('gem-200', 200), A('gem-342', 342), A('wadden', 5)])
    expect(t.get('gem-25')).toBe('bronze')
    expect(t.get('gem-100')).toBe('gold')
    expect(t.get('gem-342')).toBe('diamond')
    expect(t.get('wadden')).toBe('gold')
  })
  it('bundelt een reeks tot één achievement met huidig en volgend niveau', () => {
    const [g, w] = groupSeries([A('gem-25', 25, true), A('gem-50', 50, true), A('gem-100', 100), A('wadden', 5), A('everest', 8849, false, 'hm'), A('hm-2500', 2500, true)])
    expect(g.name).toBe('Gemeenten')
    expect(g.levels).toHaveLength(3)
    expect(g.current?.id).toBe('gem-50')
    expect(g.next?.id).toBe('gem-100')
    expect(w.unique).toBe(true)
  })
  it('gebruikt een opgegeven reeks', () => {
    const hm = groupSeries([A('everest', 8849, false, 'hm'), A('hm-2500', 2500, true)])
    expect(hm).toHaveLength(1)
    expect(hm[0].levels.map((l) => l.id)).toEqual(['hm-2500', 'everest'])
  })
})
