import { describe, expect, it } from 'vitest'
import { newPhotos } from './photoDedupe'
import type { Photo } from '../types'

const P = (id: string, name: string, t: number, lat = 52, lng = 5): Photo => ({ id, source: 'folder', name, takenAt: t, lat, lng })
describe('dubbele foto\'s', () => {
  it('herkent dezelfde foto uit een andere bron', () => {
    const have = [P('google:1', 'IMG_1234.jpg', 1_000_000)]
    expect(newPhotos([P('map:1', 'IMG_1234.JPG', 1_001_000, 48, 2)], have)).toHaveLength(0) // zelfde naam en moment
    expect(newPhotos([P('map:2', 'anders.jpg', 1_000_500)], have)).toHaveLength(0) // zelfde moment en plek
    expect(newPhotos([P('map:3', 'IMG_9999.jpg', 2_000_000)], have)).toHaveLength(1)
    expect(newPhotos([P('google:1', 'IMG_1234.jpg', 1_000_000)], have)).toHaveLength(1) // dezelfde, opnieuw
  })
})
