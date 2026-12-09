import { describe, expect, it } from 'vitest'
import { gzipSync, strToU8 } from 'fflate'
import { looksLikeBackup } from './backup'

describe('back-up herkennen op inhoud', () => {
  const json = JSON.stringify({ app: 'mijn-reizen', version: 1, createdAt: 1, trips: [] })
  it('herkent een ingepakte back-up, ook met een rare naam', async () => {
    expect(await looksLikeBackup(new Blob([gzipSync(strToU8(json)) as BlobPart]))).toBe(true)
  })
  it('herkent een al uitgepakte back-up', async () => {
    expect(await looksLikeBackup(new Blob([json]))).toBe(true)
  })
  it('geen back-up: Google Tijdlijn of een zip', async () => {
    expect(await looksLikeBackup(new Blob(['{"semanticSegments": []}']))).toBe(false)
    expect(await looksLikeBackup(new Blob([new Uint8Array([0x50, 0x4b, 3, 4])]))).toBe(false)
  })
})
