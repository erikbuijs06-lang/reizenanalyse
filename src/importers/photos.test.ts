import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { BlobWriter, TextReader, Uint8ArrayReader, ZipWriter } from '@zip.js/zip.js'
import { findPhotos, parseSidecar, sidecarTarget } from './photos'
import { listZip, zipKind, type SourceFile } from './files'
import { readBackup } from '../lib/backup'
import { gzipSync, strToU8 } from 'fflate'

const fixture = (n: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${n}`, import.meta.url)))

/** Een "bestand" in het geheugen, zoals uit een zip of map. */
const mem = (path: string, content: string | Uint8Array): SourceFile => {
  const bytes = typeof content === 'string' ? strToU8(content) : content
  const blob = new Blob([bytes as BlobPart])
  return { path, size: bytes.length, text: async () => (typeof content === 'string' ? content : ''), bytes: async () => bytes, blob: async () => blob, head: async (n) => blob.slice(0, n) }
}

const sidecar = (title: string, ts: number, lat: number, lng: number, url = `https://photos.google.com/photo/${title}`) =>
  JSON.stringify({ title, photoTakenTime: { timestamp: String(ts) }, geoData: { latitude: lat, longitude: lng }, geoDataExif: { latitude: 0, longitude: 0 }, url })

describe('sidecarTarget', () => {
  it.each([
    ['IMG_1.jpg.json', 'IMG_1.jpg'],
    ['IMG_1.jpg.supplemental-metadata.json', 'IMG_1.jpg'],
    ['IMG_20230715_143000_123.jpg.supplemental-metad.json', 'IMG_20230715_143000_123.jpg'],
    ['IMG_1.jpg.suppl.json', 'IMG_1.jpg'],
    ['IMG_1.jpg(1).json', 'IMG_1(1).jpg'],
    ['IMG_1.jpg.supplemental-metadata(2).json', 'IMG_1(2).jpg'],
    ['PXL_2024.mp4.supplemental-metadata.json', 'PXL_2024.mp4'],
  ])('%s → %s', (sc, img) => expect(sidecarTarget(sc)).toBe(img))
})

describe('parseSidecar', () => {
  it('gebruikt geoData en valt terug op geoDataExif', () => {
    expect(parseSidecar(JSON.parse(sidecar('a.jpg', 1690000000, 52.1, 5.1)))).toMatchObject({ title: 'a.jpg', takenAt: 1690000000000, lat: 52.1, lng: 5.1 })
    const exifOnly = { title: 'b.jpg', photoTakenTime: { timestamp: '1' }, geoData: { latitude: 0, longitude: 0 }, geoDataExif: { latitude: 48.8, longitude: 2.3 } }
    expect(parseSidecar(exifOnly)).toMatchObject({ lat: 48.8, lng: 2.3 })
  })
  it('zonder locatie: wel herkend, geen coördinaten', () => {
    const r = parseSidecar({ title: 'c.jpg', photoTakenTime: { timestamp: '1' }, geoData: { latitude: 0, longitude: 0 } })
    expect(r?.lat).toBeUndefined()
  })
  it('albumbestanden zijn geen foto', () => expect(parseSidecar({ title: 'Vakantie', description: '' })).toBeUndefined())
})

describe('findPhotos', () => {
  const jpg = fixture('gps.jpg')
  it('koppelt foto’s aan hun JSON, ook in albums en met (1)-namen, zonder dubbelingen', async () => {
    const files = [
      mem('Takeout/Google Foto\'s/Photos from 2023/IMG_1.jpg', jpg),
      mem('Takeout/Google Foto\'s/Photos from 2023/IMG_1.jpg.supplemental-metadata.json', sidecar('IMG_1.jpg', 1690000000, 52.37, 4.9)),
      mem('Takeout/Google Foto\'s/Vakantie/IMG_1.jpg', jpg), // zelfde foto in een album
      mem('Takeout/Google Foto\'s/Vakantie/IMG_1.jpg.supplemental-metadata.json', sidecar('IMG_1.jpg', 1690000000, 52.37, 4.9)),
      mem('Takeout/Google Foto\'s/Photos from 2023/IMG_1(1).jpg', jpg),
      mem('Takeout/Google Foto\'s/Photos from 2023/IMG_1.jpg.supplemental-metadata(1).json', sidecar('IMG_1.jpg', 1690001000, 41.39, 2.17, 'https://photos.google.com/photo/x2')),
      mem('Takeout/Google Foto\'s/Photos from 2023/VID_9.mp4', 'video'),
      mem('Takeout/Google Foto\'s/Photos from 2023/VID_9.mp4.supplemental-metadata.json', sidecar('VID_9.mp4', 1690002000, 51.5, -0.12)),
      mem('Takeout/Google Foto\'s/Photos from 2023/IMG_2.jpg.supplemental-metadata.json', JSON.stringify({ title: 'IMG_2.jpg', photoTakenTime: { timestamp: '1' }, geoData: { latitude: 0, longitude: 0 } })),
      mem('Takeout/Google Foto\'s/Photos from 2023/IMG_2.jpg', fixture('nogps.jpg')),
      mem('Takeout/Google Foto\'s/Vakantie/metadata.json', JSON.stringify({ title: 'Vakantie' })),
    ]
    const r = await findPhotos(files)
    expect(r.photos).toHaveLength(3)
    expect(r.withoutLocation).toBe(1)
    const barca = r.photos.find((p) => p.lat === 41.39)!
    expect(barca.name).toBe('IMG_1(1).jpg')
    expect(r.thumbSources.get(barca.id)?.path).toMatch(/IMG_1\(1\)\.jpg$/)
    const video = r.photos.find((p) => p.video)!
    expect(video.name).toBe('VID_9.mp4')
    expect(r.thumbSources.has(video.id)).toBe(false) // van video's maken we geen voorbeeld
  })

  it('haalt de locatie uit EXIF bij losse foto’s (map van je telefoon)', async () => {
    const r = await findPhotos([mem('Camera/IMG_9.jpg', jpg), mem('Camera/IMG_10.jpg', fixture('nogps.jpg'))])
    expect(r.photos).toHaveLength(1)
    expect(r.photos[0].lat).toBeCloseTo(52.0907, 3)
    expect(r.photos[0].lng).toBeCloseTo(5.1214, 3)
    expect(r.photos[0].source).toBe('folder')
    expect(r.photos[0].album).toBe('Camera')
    expect(new Date(r.photos[0].takenAt).getFullYear()).toBe(2023)
    expect(r.withoutLocation).toBe(1)
  })
})

describe('zips herkennen', () => {
  it('Takeout-zip wordt als Takeout herkend en uitgelezen', async () => {
    const w = new ZipWriter(new BlobWriter('application/zip'))
    await w.add('Takeout/Google Foto\'s/Photos from 2023/IMG_1.jpg', new Uint8ArrayReader(fixture('gps.jpg')))
    await w.add('Takeout/Google Foto\'s/Photos from 2023/IMG_1.jpg.supplemental-metadata.json', new TextReader(sidecar('IMG_1.jpg', 1690000000, 52.37, 4.9)))
    const blob = await w.close()
    const entries = await listZip(new File([blob], 'takeout-001.zip'))
    expect(zipKind(entries)).toBe('takeout')
    const r = await findPhotos(entries)
    expect(r.photos).toHaveLength(1)
  })
})

describe('back-up', () => {
  it('leest een gezipte back-up en weigert andere bestanden', () => {
    const data = { app: 'mijn-reizen', version: 1, createdAt: 1, trips: [], visits: [], routes: [], photos: [] }
    expect(readBackup(gzipSync(strToU8(JSON.stringify(data)))).app).toBe('mijn-reizen')
    expect(() => readBackup(gzipSync(strToU8('{"foo":1}')))).toThrow(/geen back-up/)
  })
})
