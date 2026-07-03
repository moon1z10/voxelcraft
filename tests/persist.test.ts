import { describe, expect, it } from 'vitest'
import 'fake-indexeddb/auto'
import { mulberry32 } from '../src/core/rng'
import { decodeChunk, encodeChunk } from '../src/persist/rle'
import { SaveStore, makeChunkRecord, type MetaRecord } from '../src/persist/db'
import { buildExport, parseImport } from '../src/persist/exportImport'
import { WORLDGEN_VERSION } from '../src/core/config'

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

describe('RLE 코덱 (§2.11)', () => {
  it('property — 랜덤 배열 왕복 (uniform·noise·sparse)', () => {
    const rng = mulberry32(42)
    for (let iter = 0; iter < 200; iter++) {
      const n = 512 + Math.floor(rng() * 512)
      const arr = new Uint8Array(n)
      const mode = iter % 3
      for (let i = 0; i < n; i++) {
        if (mode === 0) arr[i] = 3 // uniform
        else if (mode === 1) arr[i] = Math.floor(rng() * 256) // noise → raw 폴백 유발
        else arr[i] = rng() < 0.9 ? 0 : Math.floor(rng() * 20) // sparse
      }
      const enc = encodeChunk(arr)
      const dec = decodeChunk(enc, n)
      expect(bytesEqual(dec, arr)).toBe(true)
    }
  })
  it('uniform 은 강하게 압축, 고엔트로피는 raw 폴백', () => {
    const uniform = new Uint8Array(32768).fill(3)
    const encU = encodeChunk(uniform)
    expect(encU.raw).toBe(false)
    expect(encU.data.length).toBeLessThan(300)

    const rng = mulberry32(7)
    const noise = new Uint8Array(32768)
    for (let i = 0; i < noise.length; i++) noise[i] = Math.floor(rng() * 256)
    expect(encodeChunk(noise).raw).toBe(true)
  })
})

const sampleMeta = (): MetaRecord => ({
  saveVersion: 1,
  worldgenVersion: WORLDGEN_VERSION,
  seed: 12345,
  spawn: { x: 0.5, y: 70, z: 0.5 },
  player: { x: 1, y: 70, z: 2, yaw: 0.5, pitch: -0.1, fly: false },
  hotbar: [1, 2, 3, 4, 10, 11, 12, 8, 18],
  selectedSlot: 2,
  timeTicks: 9000,
})

describe('IndexedDB 저장 (fake-indexeddb)', () => {
  it('메타·청크 왕복', async () => {
    const store = new SaveStore()
    await store.open()
    await store.clearAll()
    const meta = sampleMeta()
    await store.saveMeta(meta)
    expect(await store.loadMeta()).toEqual(meta)

    const data = new Uint8Array([5, 1, 3, 2, 200, 0])
    await store.saveChunks([{ cx: 3, cz: -2, rec: makeChunkRecord(false, data) }])
    const rec = await store.loadChunk(3, -2)
    expect(rec).not.toBeNull()
    expect(rec!.raw).toBe(false)
    expect(bytesEqual(new Uint8Array(rec!.data), data)).toBe(true)
    expect(await store.loadChunk(9, 9)).toBeNull()
  })
})

describe('export/import (§2.11)', () => {
  it('왕복 — 재인코딩 없이 바이트 동일', async () => {
    const meta = sampleMeta()
    const chunkData = new Uint8Array([255, 3, 100, 1, 12, 18])
    const chunks = [{ key: '3,-2', rec: makeChunkRecord(false, chunkData) }]
    const file = await buildExport(meta, chunks)
    expect(file.length).toBeGreaterThan(20)
    const parsed = await parseImport(file)
    expect(parsed.meta).toEqual(meta)
    expect(parsed.chunks.length).toBe(1)
    expect(parsed.chunks[0].key).toBe('3,-2')
    expect(bytesEqual(parsed.chunks[0].rec.data, chunkData)).toBe(true)
  })
  it('worldgenVersion 불일치 → 거부', async () => {
    const meta = { ...sampleMeta(), worldgenVersion: 999 }
    const file = await buildExport(meta, [])
    await expect(parseImport(file)).rejects.toThrow(/버전 불일치/)
  })
})
