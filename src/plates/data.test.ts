import { describe, expect, it } from 'vitest'
import { COUNTRIES, country, lookupRegion, normalizeRegion } from './data'

describe('nummerbordgegevens', () => {
  it('kent de landen met Nederlandse namen en aliassen', () => {
    expect(country('D')?.name).toBe('Duitsland')
    expect(country('GB')?.code).toBe('UK')
    expect(COUNTRIES.length).toBeGreaterThan(200)
  })
  it('vindt Duitse regiocodes', () => {
    const d = country('D')!
    expect(lookupRegion(d, 'm').exact?.name).toBe('München')
    expect(lookupRegion(d, 'WOB').exact?.group).toBe('Niedersachsen')
    expect(lookupRegion(d, 'WO').matches.map((x) => x.code)).toContain('WOB')
    expect(d.regions!.filter((x) => !x.old).length).toBeGreaterThan(700)
  })
  it('eerste letter telt bij Polen en het VK', () => {
    expect(lookupRegion(country('PL')!, 'PO').exact?.name).toBe('Wielkopolskie')
    expect(normalizeRegion(country('UK')!, 'la 51')).toBe('L')
  })
  it('Frankrijk op departementsnummer', () => {
    expect(lookupRegion(country('F')!, '75').exact?.name).toBe('Paris')
    expect(lookupRegion(country('F')!, '2a').exact?.name).toBe('Corse-du-Sud')
  })
})
