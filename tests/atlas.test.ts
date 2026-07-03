import { describe, expect, it } from 'vitest'
import { buildAtlas, extractTile } from '../src/textures/atlas'
import { TILE_INDEX } from '../src/textures/tiles'

function fnv1a(data: Uint8ClampedArray): number {
  let h = 0x811c9dc5
  for (let i = 0; i < data.length; i++) {
    h ^= data[i]
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

describe('절차적 아틀라스', () => {
  it('같은 시드 → 픽셀 단위 결정적 (Node 실행 — Canvas2D 비의존 증명)', () => {
    const a = buildAtlas(123)
    const b = buildAtlas(123)
    expect(a.width).toBe(256)
    expect(a.data.length).toBe(256 * 256 * 4)
    expect(fnv1a(a.data)).toBe(fnv1a(b.data))
  })
  it('다른 시드 → 다른 픽셀', () => {
    expect(fnv1a(buildAtlas(1).data)).not.toBe(fnv1a(buildAtlas(2).data))
  })
  it('유리는 내부 투명·테두리 불투명, 물은 반투명', () => {
    const atlas = buildAtlas(123)
    const glass = extractTile(atlas, TILE_INDEX.glass)
    expect(glass[(0 * 16 + 0) * 4 + 3]).toBe(255) // 테두리
    expect(glass[(8 * 16 + 4) * 4 + 3]).toBe(0) // 내부 (광택 줄 피한 위치)
    const water = extractTile(atlas, TILE_INDEX.water)
    expect(water[3]).toBeGreaterThan(100)
    expect(water[3]).toBeLessThan(255)
  })
  it('불투명 블록 타일은 알파 255', () => {
    const atlas = buildAtlas(123)
    for (const name of ['dirt', 'stone', 'sand', 'planks', 'brick'] as const) {
      const t = extractTile(atlas, TILE_INDEX[name])
      for (let i = 3; i < t.length; i += 4) expect(t[i]).toBe(255)
    }
  })
})
