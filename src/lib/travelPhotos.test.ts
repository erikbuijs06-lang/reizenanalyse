import { describe, expect, it } from 'vitest'
import { travelPhotoIds } from './travelPhotos'

describe('travelPhotoIds', () => {
  it('kiest foto’s ver van huis', () => {
    const home = Array.from({ length: 40 }, (_, i) => ({ id: `h${i}`, lat: 52.09 + i * 0.001, lng: 5.12 }))
    const trip = [{ id: 'b', lat: 60.39, lng: 5.32 }, { id: 'n', lat: 52.2, lng: 5.2 }]
    expect([...travelPhotoIds([...home, ...trip])]).toEqual(['b'])
  })
  it('weinig foto’s: allemaal', () => {
    expect(travelPhotoIds([{ id: 'a', lat: 1, lng: 1 }, { id: 'b', lat: 2, lng: 2 }]).size).toBe(2)
  })
})
