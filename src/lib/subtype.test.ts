import { describe, expect, it } from 'vitest'
import { subtypeNl } from './subtype'
describe('subtypeNl', () => {
  it('vertaalt Strava-soorten', () => { expect(subtypeNl('Ride')).toBe('Fietsrit'); expect(subtypeNl('Walk')).toBe('Wandeling') })
  it('laat Nederlandse namen staan', () => { expect(subtypeNl('Trein · 2e klas')).toBe('Trein · 2e klas') })
})
