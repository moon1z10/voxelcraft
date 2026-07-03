import { describe, expect, it } from 'vitest'
import { Block } from '../src/voxel/blocks'
import { createPlayer } from '../src/player/physics'
import type { GetBlock } from '../src/player/physics'
import { pickBlock, tryBreak, tryPlace } from '../src/player/interact'

// 잔디 바닥 (y=9) 위 플레이어, 아래를 봄
function looker(pitch = -Math.PI / 2, yaw = 0) {
  const p = createPlayer(0.5, 10, 0.5)
  p.frozen = false
  p.pitch = pitch
  p.yaw = yaw
  return p
}
const grassFloor: GetBlock = (_x, y, _z) => (y === 9 ? Block.Grass : y < 9 ? Block.Dirt : Block.Air)

describe('설치 (§1.6)', () => {
  it('바닥 상면 조준 → 그 위 셀에 설치', () => {
    // 발 앞쪽 바닥을 비스듬히 조준 (자기 AABB 겹침 회피)
    const p = looker(-0.9, -Math.PI / 2) // +X 쪽 아래
    const r = tryPlace(grassFloor, p, Block.Stone)
    expect(r).not.toBeNull()
    expect(r!.y).toBe(10)
    expect(r!.placed).toBe(Block.Stone)
  })
  it('식물 조준 → 치환 설치', () => {
    const world = withFlower()
    const p = looker(-0.35, -Math.PI / 2)
    const r = tryPlace(world, p, Block.Stone)
    expect(r).toMatchObject({ x: 2, y: 10, z: 0, placed: Block.Stone })
  })
  it('꽃은 흙류 위에만 — 돌 위 거부', () => {
    const stoneFloor: GetBlock = (_x, y, _z) => (y === 9 ? Block.Stone : Block.Air)
    const p = looker(-0.9, -Math.PI / 2)
    expect(tryPlace(stoneFloor, p, Block.Flower)).toBeNull()
    expect(tryPlace(grassFloor, p, Block.Flower)).not.toBeNull()
  })
  it('플레이어 AABB 겹침 거부', () => {
    const p = looker(-Math.PI / 2) // 정수리 아래 = 발밑 셀 위 = 플레이어 점유 셀
    const r = tryPlace(grassFloor, p, Block.Stone)
    expect(r).toBeNull()
  })
  it('물은 플레이어 위치에도 설치 가능 (비고체)', () => {
    const p = looker(-Math.PI / 2)
    const r = tryPlace(grassFloor, p, Block.Water)
    expect(r).not.toBeNull()
    expect(r!.placed).toBe(Block.Water)
  })
})

function withFlower(): GetBlock {
  return (x, y, z) => {
    if (x === 2 && y === 10 && z === 0) return Block.Flower
    if (y === 9) return Block.Grass
    if (y < 9) return Block.Dirt
    return Block.Air
  }
}

describe('파괴 (§1.6)', () => {
  it('바닥 파괴 + 위 식물 연쇄 제거', () => {
    const world: GetBlock = (x, y, z) => {
      if (x === 2 && y === 10 && z === 0) return Block.Flower
      if (x === 2 && y === 9 && z === 0) return Block.Grass // 고립 기둥 — 사이 셀은 공기
      return Block.Air
    }
    // 가파른 각도로 (2,9) 잔디의 -X 면을 직접 조준 — 위 꽃 셀 (2,10) 을 통과하지 않는 경로
    const p = looker(-0.95, -Math.PI / 2)
    const edits = tryBreak(world, p, false)
    expect(edits).not.toBeNull()
    expect(edits!.length).toBe(2)
    expect(edits![0]).toMatchObject({ y: 9, placed: Block.Air })
    expect(edits![1]).toMatchObject({ y: 10, placed: Block.Air })
  })
  it('베드락 파괴 거부', () => {
    const world: GetBlock = (_x, y, _z) => (y === 9 ? Block.Bedrock : Block.Air)
    expect(tryBreak(world, looker(-0.9, -Math.PI / 2), false)).toBeNull()
  })
  it('물 선택 중 물 제거', () => {
    const world: GetBlock = (x, y, _z) => (y === 9 ? Block.Stone : x === 2 && y === 10 ? Block.Water : Block.Air)
    const p = looker(-0.35, -Math.PI / 2)
    const edits = tryBreak(world, p, true)
    expect(edits).toEqual([{ x: 2, y: 10, z: 0, placed: Block.Air }])
  })
})

describe('블록 픽 (§1.1)', () => {
  it('핫바에 있으면 선택 전환, 없으면 현재 칸 교체', () => {
    const p = looker(-0.9, -Math.PI / 2)
    const inBar = pickBlock(grassFloor, p, [Block.Grass, Block.Stone], 1)
    expect(inBar).toMatchObject({ selected: 0 })
    expect(inBar!.hotbar).toEqual([Block.Grass, Block.Stone]) // 불변

    const notInBar = pickBlock(grassFloor, p, [Block.Dirt, Block.Stone], 1)
    expect(notInBar).toMatchObject({ selected: 1 })
    expect(notInBar!.hotbar[1]).toBe(Block.Grass) // 현재 칸 교체
  })
})
