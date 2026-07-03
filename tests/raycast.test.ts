import { describe, expect, it } from 'vitest'
import { Block, UNLOADED } from '../src/voxel/blocks'
import { raycast } from '../src/player/raycast'
import type { GetBlock } from '../src/player/physics'

const empty: GetBlock = () => Block.Air

function withBlocks(blocks: Record<string, number>): GetBlock {
  return (x, y, z) => blocks[`${x},${y},${z}`] ?? Block.Air
}

describe('DDA 레이캐스트 (§1.6)', () => {
  it('축 정렬 히트 + 면 법선', () => {
    const g = withBlocks({ '3,11,0': Block.Stone })
    const hit = raycast(g, 0.5, 11.5, 0.5, 1, 0, 0, 5)
    expect(hit).toMatchObject({ x: 3, y: 11, z: 0, nx: -1, ny: 0, nz: 0 })
  })
  it('아래 보기 — 바닥 히트, 법선 +Y', () => {
    const g: GetBlock = (_x, y, _z) => (y <= 9 ? Block.Stone : Block.Air)
    const hit = raycast(g, 0.5, 11.62, 0.5, 0, -1, 0, 5)
    expect(hit).toMatchObject({ x: 0, y: 9, z: 0, ny: 1 })
  })
  it('대각·음수 좌표', () => {
    const g = withBlocks({ '-3,11,-3': Block.Stone })
    const hit = raycast(g, 0.5, 11.5, 0.5, -1, 0, -1, 6)
    expect(hit).toMatchObject({ x: -3, y: 11, z: -3 })
  })
  it('최대 거리 밖 = 미스', () => {
    const g = withBlocks({ '7,11,0': Block.Stone })
    expect(raycast(g, 0.5, 11.5, 0.5, 1, 0, 0, 5)).toBeNull()
  })
  it('물 통과 (기본) / 물 타겟 (물 선택 중)', () => {
    const g = withBlocks({ '2,11,0': Block.Water, '4,11,0': Block.Stone })
    const through = raycast(g, 0.5, 11.5, 0.5, 1, 0, 0, 6, false)
    expect(through).toMatchObject({ x: 4, id: Block.Stone })
    const target = raycast(g, 0.5, 11.5, 0.5, 1, 0, 0, 6, true)
    expect(target).toMatchObject({ x: 2, id: Block.Water })
  })
  it('십자 식물은 히트', () => {
    const g = withBlocks({ '2,11,0': Block.Flower })
    expect(raycast(g, 0.5, 11.5, 0.5, 1, 0, 0, 5)).toMatchObject({ x: 2, id: Block.Flower })
  })
  it('미로드 청크 도달 = 미스 (§1.6)', () => {
    const g: GetBlock = (x) => (x >= 3 ? UNLOADED : Block.Air)
    expect(raycast(g, 0.5, 11.5, 0.5, 1, 0, 0, 5)).toBeNull()
  })
  it('빈 월드 미스', () => {
    expect(raycast(empty, 0, 50, 0, 0.3, -0.5, 0.8, 5)).toBeNull()
  })
})
