import { describe, expect, it } from 'vitest'
import { hashCoords, hashString, mulberry32 } from '../src/core/rng'
import { inChunkBounds, voxelIndex } from '../src/voxel/chunk'
import { BLOCKS, Block, DEFAULT_HOTBAR, PALETTE, blockDef } from '../src/voxel/blocks'
import { TILE_INDEX } from '../src/textures/tiles'
import { packChunkKey, unpackChunkKey } from '../src/voxel/world'

describe('rng', () => {
  it('mulberry32 는 같은 시드에서 같은 수열을 낸다', () => {
    const a = mulberry32(12345)
    const b = mulberry32(12345)
    for (let i = 0; i < 100; i++) expect(a()).toBe(b())
  })
  it('다른 시드는 다른 수열', () => {
    const a = mulberry32(1)()
    const b = mulberry32(2)()
    expect(a).not.toBe(b)
  })
  it('hashString/hashCoords 결정성', () => {
    expect(hashString('voxelcraft')).toBe(hashString('voxelcraft'))
    expect(hashCoords(42, 3, -7)).toBe(hashCoords(42, 3, -7))
    expect(hashCoords(42, 3, -7)).not.toBe(hashCoords(42, -7, 3))
  })
})

describe('chunk index', () => {
  it('voxelIndex 왕복 — 전 좌표 유일', () => {
    const seen = new Set<number>()
    for (let y = 0; y < 128; y++)
      for (let z = 0; z < 16; z++)
        for (let x = 0; x < 16; x++) {
          const i = voxelIndex(x, y, z)
          expect(seen.has(i)).toBe(false)
          seen.add(i)
        }
    expect(seen.size).toBe(32768)
    expect(inChunkBounds(0, 0, 0)).toBe(true)
    expect(inChunkBounds(16, 0, 0)).toBe(false)
    expect(inChunkBounds(0, 128, 0)).toBe(false)
  })
  it('packChunkKey 왕복 (음수 포함)', () => {
    for (const [cx, cz] of [[0, 0], [-1, -1], [100, -200], [-1875, 1875]] as const) {
      expect(unpackChunkKey(packChunkKey(cx, cz))).toEqual([cx, cz])
    }
  })
})

describe('블록 레지스트리 불변식', () => {
  it('비공기 블록은 전부 타일 보유 + 타일명이 아틀라스에 존재', () => {
    for (const b of BLOCKS) {
      if (b.id === Block.Air) continue
      for (const t of [b.tiles.top, b.tiles.side, b.tiles.bottom]) {
        expect(TILE_INDEX[t], `${b.name} 타일 ${t}`).toBeTypeOf('number')
      }
    }
  })
  it('십자형은 비고체·replaceable, 물은 비고체·replaceable', () => {
    for (const b of BLOCKS.filter((b) => b.renderClass === 'cross')) {
      expect(b.solid).toBe(false)
      expect(b.replaceable).toBe(true)
      expect(b.supportOn).not.toBeNull()
    }
    expect(blockDef(Block.Water).solid).toBe(false)
    expect(blockDef(Block.Water).replaceable).toBe(true)
  })
  it('팔레트는 베드락·공기 제외, 기본 핫바는 9칸 전부 설치 가능', () => {
    expect(PALETTE).not.toContain(Block.Air)
    expect(PALETTE).not.toContain(Block.Bedrock)
    expect(DEFAULT_HOTBAR.length).toBe(9)
    for (const id of DEFAULT_HOTBAR) expect(PALETTE).toContain(id)
  })
})
