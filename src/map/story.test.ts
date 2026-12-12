import { describe, expect, it } from 'vitest'
import { buildStory, momentMs } from './story'
import type { JournalStep, Photo } from '../types'

const day = (d: number, h = 10) => new Date(2025, 6, d, h).getTime()
const step = (id: string, d: number, lng: number, lat: number, description = ''): JournalStep => ({ id, trip: 'Noorwegen', name: id, description, lat, lng, start: day(d) })
describe('verhaal', () => {
  it('reist naar elke stap en staat stil bij stappen met tekst of foto\'s', () => {
    const steps = [step('Hirtshals', 1, 9.96, 57.59, 'Boot'), step('Bergen', 2, 5.32, 60.39, 'Regen'), step('Leeg', 3, 7.1, 60.86)]
    const photos: Photo[] = [{ id: 'f1', source: 'polarsteps', takenAt: day(2), lat: 60.39, lng: 5.32, name: 'a.jpg', step: 'Bergen' }]
    const ev = buildStory(day(1, 0), day(4, 0), [], steps, photos)
    expect(ev.map((e) => e.type)).toEqual(['day', 'moment', 'day', 'hop', 'moment', 'day', 'hop'])
    const bergen = ev.find((e) => e.type === 'moment' && e.moment.title === 'Bergen')
    expect(bergen && bergen.type === 'moment' && bergen.moment.photos.length).toBe(1)
  })
  it('lange teksten blijven langer staan', () => {
    const m = { key: 'x', t: 0, lng: 0, lat: 0, title: 'x', photos: [] }
    expect(momentMs({ ...m, text: 'kort' })).toBe(5000)
    expect(momentMs({ ...m, text: 'a'.repeat(400) })).toBeGreaterThan(20000)
  })
})
