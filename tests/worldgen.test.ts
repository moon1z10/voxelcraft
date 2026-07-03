import { describe, expect, it } from 'vitest'
import { SEA_LEVEL } from '../src/core/config'
import { Block } from '../src/voxel/blocks'
import { voxelIndex } from '../src/voxel/chunk'
import { Simplex, fbm2 } from '../src/worldgen/noise'
import { Generator, findSpawn } from '../src/worldgen/terrain'

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

describe('노이즈 프리미티브', () => {
  it('결정성 — 같은 시드·좌표 → 같은 값 (골든 동결)', () => {
    const n = new Simplex(42)
    const samples: number[] = []
    for (let i = 0; i < 8; i++) samples.push(n.noise2(i * 1.37, i * -2.11))
    const n2 = new Simplex(42)
    const samples2: number[] = []
    for (let i = 0; i < 8; i++) samples2.push(n2.noise2(i * 1.37, i * -2.11))
    expect(samples).toEqual(samples2)
  })
  it('범위 — 2D/3D 대략 [-1,1]', () => {
    const n = new Simplex(7)
    for (let i = 0; i < 2000; i++) {
      const v2 = n.noise2(i * 0.13, i * 0.07)
      const v3 = n.noise3(i * 0.11, i * 0.05, i * 0.09)
      expect(Math.abs(v2)).toBeLessThanOrEqual(1.05)
      expect(Math.abs(v3)).toBeLessThanOrEqual(1.05)
    }
  })
  it('fbm2 정규화 범위', () => {
    const n = new Simplex(9)
    for (let i = 0; i < 500; i++) {
      expect(Math.abs(fbm2(n, i * 0.21, i * -0.17, 5))).toBeLessThanOrEqual(1.05)
    }
  })
})

describe('지형 생성', () => {
  it('같은 시드+좌표 → 청크 바이트 동일 (결정성 재생성 검증)', () => {
    const g1 = new Generator(12345)
    const g2 = new Generator(12345)
    const a = g1.generateChunk(3, -2)
    const b = g2.generateChunk(3, -2)
    expect(bytesEqual(a.voxels, b.voxels)).toBe(true)
    expect(bytesEqual(a.biomes, b.biomes)).toBe(true)
  })
  it('다른 시드 → 다른 지형', () => {
    const a = new Generator(1).generateChunk(0, 0)
    const b = new Generator(2).generateChunk(0, 0)
    expect(bytesEqual(a.voxels, b.voxels)).toBe(false)
  })
  it('y=0 은 전부 베드락, 물은 해수면 이하에만', () => {
    const { voxels } = new Generator(777).generateChunk(0, 0)
    for (let z = 0; z < 16; z++)
      for (let x = 0; x < 16; x++) {
        expect(voxels[voxelIndex(x, 0, z)]).toBe(Block.Bedrock)
      }
    for (let y = SEA_LEVEL + 1; y < 128; y++)
      for (let z = 0; z < 16; z++)
        for (let x = 0; x < 16; x++) {
          expect(voxels[voxelIndex(x, y, z)]).not.toBe(Block.Water)
        }
  })
  it('스폰은 결정적이고 해수면 이상 육지를 찾는다', () => {
    const g = new Generator(12345)
    const s1 = findSpawn(g)
    const s2 = findSpawn(g)
    expect(s1).toEqual(s2)
    expect(g.heightAt(Math.floor(s1.x), Math.floor(s1.z))).toBeGreaterThanOrEqual(SEA_LEVEL)
    expect(s1.y).toBeGreaterThan(SEA_LEVEL)
  })
  it('heightAt 은 generateChunk 지표와 일치', () => {
    const g = new Generator(555)
    const { voxels } = g.generateChunk(1, 1)
    // 동굴이 지표를 깎지 않은 기둥에서 검증 (몇 개 샘플)
    let checked = 0
    for (let x = 0; x < 16 && checked < 4; x++) {
      const h = g.heightAt(16 + x, 16)
      const idx = voxelIndex(x, h, 0)
      const above = voxelIndex(x, h + 1, 0)
      const surf = voxels[idx]
      if (surf === Block.Air) continue // 동굴 관통 기둥은 스킵
      if (h >= SEA_LEVEL) {
        expect([Block.Grass, Block.SnowGrass, Block.Sand].includes(surf as number)).toBe(true)
        expect([Block.Air, Block.Flower, Block.TallGrass, Block.Cactus, Block.Leaves, Block.Log].includes(voxels[above] as number)).toBe(true)
        checked++
      }
    }
    expect(checked).toBeGreaterThan(0)
  })
})
