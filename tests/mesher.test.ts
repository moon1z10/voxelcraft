import { describe, expect, it } from 'vitest'
import { CHUNK_X, CHUNK_Y, CHUNK_Z } from '../src/core/config'
import { Block } from '../src/voxel/blocks'
import { meshChunk, shouldRenderFace } from '../src/meshing/mesher'
import { PAD_X, PAD_Z, paddedIndex } from '../src/meshing/padding'

function emptyPadded(): Uint8Array {
  return new Uint8Array(PAD_X * CHUNK_Y * PAD_Z)
}
function set(p: Uint8Array, x: number, y: number, z: number, id: number): void {
  p[paddedIndex(x + 1, y, z + 1)] = id // 로컬 좌표 → 패딩 좌표
}
const biomes = new Uint8Array(CHUNK_X * CHUNK_Z)
const quads = (b: { positions: Float32Array }) => b.positions.length / 12

describe('면 생성 매트릭스', () => {
  it('불투명-불투명 컬, 불투명-유리 생성, 유리 동일 id 컬', () => {
    expect(shouldRenderFace(Block.Stone, Block.Stone)).toBe(false)
    expect(shouldRenderFace(Block.Stone, Block.Glass)).toBe(true)
    expect(shouldRenderFace(Block.Glass, Block.Glass)).toBe(false)
    expect(shouldRenderFace(Block.Glass, Block.Stone)).toBe(false)
    expect(shouldRenderFace(Block.Glass, Block.Air)).toBe(true)
    expect(shouldRenderFace(Block.Leaves, Block.Leaves)).toBe(true) // 잎-잎 유지
    expect(shouldRenderFace(Block.Water, Block.Water)).toBe(false)
    expect(shouldRenderFace(Block.Water, Block.Glass)).toBe(false)
    expect(shouldRenderFace(Block.Water, Block.Air)).toBe(true)
    expect(shouldRenderFace(Block.Stone, Block.Water)).toBe(true)
  })
})

describe('메셔', () => {
  it('고립 복셀 = 6면 (24정점·36인덱스), 다른 버킷 0', () => {
    const p = emptyPadded()
    set(p, 5, 5, 5, Block.Stone)
    const m = meshChunk(p, biomes)
    expect(quads(m.opaque)).toBe(6)
    expect(m.opaque.indices.length).toBe(36)
    expect(quads(m.cutout)).toBe(0)
    expect(quads(m.water)).toBe(0)
    expect(m.yMin).toBe(5)
    expect(m.yMax).toBe(6)
  })
  it('인접 2복셀 = 10면 (공유면 컬)', () => {
    const p = emptyPadded()
    set(p, 5, 5, 5, Block.Stone)
    set(p, 6, 5, 5, Block.Stone)
    expect(quads(meshChunk(p, biomes).opaque)).toBe(10)
  })
  it('완전 매몰 = 상면 256개만 (전체 돌기둥 — 월드 최상단만 노출)', () => {
    const p = new Uint8Array(PAD_X * CHUNK_Y * PAD_Z).fill(Block.Stone)
    const m = meshChunk(p, biomes)
    expect(quads(m.opaque)).toBe(16 * 16) // y=127 상면만
  })
  it('유리 2연속 = 10면 (동일 id 내부면 컬)', () => {
    const p = emptyPadded()
    set(p, 5, 5, 5, Block.Glass)
    set(p, 6, 5, 5, Block.Glass)
    expect(quads(meshChunk(p, biomes).cutout)).toBe(10)
  })
  it('돌+유리 인접: 돌 6면(유리 향한 면 생성), 유리 5면', () => {
    const p = emptyPadded()
    set(p, 5, 5, 5, Block.Stone)
    set(p, 6, 5, 5, Block.Glass)
    const m = meshChunk(p, biomes)
    expect(quads(m.opaque)).toBe(6)
    expect(quads(m.cutout)).toBe(5)
  })
  it('물 단일 셀: 6면, 상면은 14/16 로 낮아짐', () => {
    const p = emptyPadded()
    set(p, 5, 60, 5, Block.Water)
    const m = meshChunk(p, biomes)
    expect(quads(m.water)).toBe(6)
    let foundLowered = false
    for (let i = 1; i < m.water.positions.length; i += 3) {
      const y = m.water.positions[i]
      expect(y === 60 || Math.abs(y - (60 + 14 / 16)) < 1e-6).toBe(true)
      if (Math.abs(y - (60 + 14 / 16)) < 1e-6) foundLowered = true
    }
    expect(foundLowered).toBe(true)
  })
  it('물 2단: 내부면 컬 — 위 셀만 상면 낮춤', () => {
    const p = emptyPadded()
    set(p, 5, 60, 5, Block.Water)
    set(p, 5, 61, 5, Block.Water)
    const m = meshChunk(p, biomes)
    expect(quads(m.water)).toBe(10)
  })
  it('십자 식물 = 쿼드 2장 (컷아웃)', () => {
    const p = emptyPadded()
    set(p, 5, 5, 5, Block.Flower)
    const m = meshChunk(p, biomes)
    expect(quads(m.cutout)).toBe(2)
  })
  it('AO — 인접 차폐물이 있으면 상면 코너 정점색이 어두워진다', () => {
    const base = emptyPadded()
    set(base, 5, 5, 5, Block.Stone)
    const lone = meshChunk(base, biomes)
    // 상면 쿼드 = 4정점 전부 y=6 인 쿼드만 선택 (측면 쿼드의 상단 코너 제외)
    const topColors = (m: typeof lone) => {
      const out: number[] = []
      const vertCount = m.opaque.positions.length / 3
      for (let q = 0; q < vertCount / 4; q++) {
        let allTop = true
        for (let i = 0; i < 4; i++) {
          if (m.opaque.positions[(q * 4 + i) * 3 + 1] !== 6) allTop = false
        }
        if (allTop) {
          for (let i = 0; i < 4; i++) out.push(m.opaque.colors[(q * 4 + i) * 3])
        }
      }
      return out
    }
    const loneTop = topColors(lone)
    expect(loneTop.length).toBe(4)
    expect(new Set(loneTop).size).toBe(1) // 고립: ao=3 균일

    const withNb = emptyPadded()
    set(withNb, 5, 5, 5, Block.Stone)
    set(withNb, 6, 6, 5, Block.Stone) // 상면 대각 차폐자
    const shaded = topColors(meshChunk(withNb, biomes))
    expect(Math.min(...shaded)).toBeLessThan(Math.max(...shaded))
  })
  it('미로드 이웃(UNLOADED=255) 향한 면은 생성 안 함', () => {
    const p = emptyPadded()
    set(p, 0, 5, 5, Block.Stone)
    // 패딩 서쪽 열을 UNLOADED 로
    for (let y = 0; y < CHUNK_Y; y++)
      for (let z = 0; z < PAD_Z; z++) p[paddedIndex(0, y, z)] = 255
    const m = meshChunk(p, biomes)
    expect(quads(m.opaque)).toBe(5) // 서쪽 면 생략
  })
})
