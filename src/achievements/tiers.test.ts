import { describe, expect, it } from 'vitest'
import { seriesOf, tiers } from './tiers'
import type { Achievement } from './compute'

const A = (id: string, target: number): Achievement => ({ id, category: 'Gebieden', icon: '🏘️', title: id, description: '', achieved: false, progress: { current: 0, target } })

describe('tiers', () => {
  it('groepeert reeksen', () => {
    expect(seriesOf('gem-25')).toBe('gem')
    expect(seriesOf('km-cycling-1000')).toBe('km-cycling')
    expect(seriesOf('wadden')).toBe('wadden')
  })
  it('loopt op van brons naar platina', () => {
    const t = tiers([A('gem-25', 25), A('gem-50', 50), A('gem-100', 100), A('gem-200', 200), A('gem-342', 342), A('wadden', 5)])
    expect(t.get('gem-25')).toBe('bronze')
    expect(t.get('gem-100')).toBe('silver')
    expect(t.get('gem-200')).toBe('gold')
    expect(t.get('gem-342')).toBe('platinum')
    expect(t.get('wadden')).toBe('silver')
  })
})
