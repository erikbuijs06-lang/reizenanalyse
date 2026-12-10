import { describe, expect, it } from 'vitest'
import { parseLocations, parseTrip } from './polarsteps'

const trip = {
  name: 'Noorwegen 2025',
  all_steps: [
    { id: 11, display_name: 'Bergen', description: 'Regen, maar de Fløyen op gelopen.\nPrachtig uitzicht.', start_time: 1751364000, end_time: null, location: { lat: 60.39, lon: 5.32, name: 'Bergen', country_code: 'no' } },
    { id: 12, name: 'Flåm', description: '', start_time: 1751450400, location: { lat: 60.86, lon: 7.11, name: 'Flåm' } },
    { id: 13, name: 'kapot', start_time: 1751536800, location: {} },
  ],
}

describe('Polarsteps', () => {
  it('leest stappen met beschrijving en maakt er bezoeken van', () => {
    const { steps, visits } = parseTrip(trip)
    expect(steps).toHaveLength(2)
    expect(steps[0]).toMatchObject({ id: 'ps:11', trip: 'Noorwegen 2025', name: 'Bergen', country: 'NO', start: 1751364000000 })
    expect(steps[0].description).toMatch(/Fløyen/)
    expect(visits[0].end).toBe(steps[1].start) // tot de volgende stap
    expect(visits[1].end - visits[1].start).toBe(3 * 3600000)
  })
  it('leest de gevolgde route, zonder dubbele punten', () => {
    const v = parseLocations({ locations: [{ lat: 60.39, lon: 5.32, time: 1751364000 }, { lat: 60.3901, lon: 5.3201, time: 1751364060 }, { lat: 60.5, lon: 6, time: 1751370000 }] })
    expect(v).toHaveLength(2)
    expect(v[0].source).toBe('polarsteps')
  })
})
