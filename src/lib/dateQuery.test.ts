import { describe, expect, it } from 'vitest'
import { parseDateQuery } from './dateQuery'

const now = new Date(2026, 11, 12).getTime()
const d = (t: number) => new Date(t).toISOString().slice(0, 10)
describe('parseDateQuery', () => {
  it('maand met jaar', () => { const r = parseDateQuery('juli 2025', now)!; expect(r.kind).toBe('maand'); expect(new Date(r.from).getMonth()).toBe(6); expect(new Date(r.to).getDate()).toBe(31) })
  it('maand zonder jaar: de laatste', () => { expect(new Date(parseDateQuery('jul', now)!.from).getFullYear()).toBe(2026) })
  it('december zonder jaar is dit jaar, nog niet voorbij maar al begonnen', () => { expect(new Date(parseDateQuery('december', now)!.from).getFullYear()).toBe(2026) })
  it('jaar', () => { expect(parseDateQuery('2025', now)!.kind).toBe('jaar') })
  it('dag in woorden en cijfers', () => {
    expect(new Date(parseDateQuery('12 juli 2025', now)!.from).getDate()).toBe(12)
    expect(new Date(parseDateQuery('12-7-2025', now)!.from).getMonth()).toBe(6)
    expect(new Date(parseDateQuery('2025-07-12', now)!.from).getDate()).toBe(12)
  })
  it('seizoen', () => { const r = parseDateQuery('zomer 2024', now)!; expect(new Date(r.from).getMonth()).toBe(5); expect(new Date(r.to).getMonth()).toBe(8) })
  it('winter loopt door in het volgende jaar', () => { expect(new Date(parseDateQuery('winter 2024', now)!.to).getFullYear()).toBe(2025) })
  it('geen datum', () => { expect(parseDateQuery('Utrecht', now)).toBeNull(); expect(parseDateQuery('30 februari 2025', now)).toBeNull() })
  void d
})
