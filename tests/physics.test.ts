import { describe, expect, it } from 'vitest'
import { Block, UNLOADED } from '../src/voxel/blocks'
import {
  createPlayer, playerColumnsLoaded, stepPlayer, type GetBlock, type MoveIntents,
} from '../src/player/physics'

const NONE: MoveIntents = { forward: false, back: false, left: false, right: false, jump: false, down: false, sprint: false }
const flatFloor: GetBlock = (_x, y, _z) => (y <= 9 ? Block.Stone : Block.Air)

function settle(getBlock: GetBlock, x = 0.5, y = 12, z = 0.5) {
  const p = createPlayer(x, y, z)
  p.frozen = false
  for (let i = 0; i < 120; i++) stepPlayer(p, NONE, getBlock)
  return p
}

describe('플레이어 물리', () => {
  it('착지 — 평지에 떨어지면 바닥 위(y=10)에 멈추고 onGround', () => {
    const p = settle(flatFloor)
    expect(p.y).toBeCloseTo(10, 3)
    expect(p.onGround).toBe(true)
    expect(p.vy).toBe(0)
  })

  it('점프 높이 ≈ 1.2~1.35 (고정 스텝 결정적)', () => {
    const p = settle(flatFloor)
    let apex = p.y
    stepPlayer(p, { ...NONE, jump: true }, flatFloor)
    for (let i = 0; i < 60; i++) {
      stepPlayer(p, NONE, flatFloor)
      apex = Math.max(apex, p.y)
    }
    expect(apex - 10).toBeGreaterThan(1.15)
    expect(apex - 10).toBeLessThan(1.4)
    expect(p.y).toBeCloseTo(10, 3) // 다시 착지
  })

  it('벽 슬라이드 — 대각 이동 시 벽 축만 멈추고 다른 축은 진행', () => {
    const wallWorld: GetBlock = (x, y, _z) => {
      if (y <= 9) return Block.Stone
      if (x === 2 && y <= 12) return Block.Stone
      return Block.Air
    }
    const p = settle(wallWorld)
    p.yaw = Math.PI * 1.25 // -Z 기준 회전 — forward 가 +x+z 방향이 되도록
    const startZ = p.z
    for (let i = 0; i < 60; i++) stepPlayer(p, { ...NONE, forward: true }, wallWorld)
    expect(p.x).toBeLessThan(2 - 0.29) // 벽 앞에서 멈춤
    expect(Math.abs(p.z - startZ)).toBeGreaterThan(1) // 슬라이드 진행
  })

  it('천장 — 점프 시 머리가 천장에 막힌다', () => {
    const cave: GetBlock = (_x, y, _z) => (y <= 9 || y === 12 ? Block.Stone : Block.Air)
    const p = settle(cave, 0.5, 10.1)
    stepPlayer(p, { ...NONE, jump: true }, cave)
    let maxY = p.y
    for (let i = 0; i < 30; i++) {
      stepPlayer(p, NONE, cave)
      maxY = Math.max(maxY, p.y)
    }
    expect(maxY + 1.8).toBeLessThanOrEqual(12.001)
  })

  it('1×2 통로 통과 가능, 1×1 은 불가 (키 1.8)', () => {
    // x=3 벽에 구멍: 높이 2 (y=10,11) — 통과 / 높이 1 (y=10) — 불가
    const world = (holeTop: number): GetBlock => (x, y, _z) => {
      if (y <= 9) return Block.Stone
      if (x === 3 && !(y >= 10 && y <= holeTop)) return Block.Stone
      return Block.Air
    }
    for (const [holeTop, shouldPass] of [[11, true], [10, false]] as const) {
      const w = world(holeTop)
      const p = settle(w, 1.5, 10.5)
      p.yaw = -Math.PI / 2 // forward = +X
      for (let i = 0; i < 120; i++) stepPlayer(p, { ...NONE, forward: true }, w)
      if (shouldPass) expect(p.x).toBeGreaterThan(4)
      else expect(p.x).toBeLessThan(3)
    }
  })

  it('미로드 청크 진입 차단 (§1.6 — 고체 취급)', () => {
    const w: GetBlock = (x, y, _z) => {
      if (x >= 5) return UNLOADED
      return y <= 9 ? Block.Stone : Block.Air
    }
    const p = settle(w)
    p.yaw = -Math.PI / 2
    for (let i = 0; i < 120; i++) stepPlayer(p, { ...NONE, forward: true }, w)
    expect(p.x).toBeLessThan(5 - 0.29)
  })

  it('물리 동결 — 기둥 로드 전에는 낙하하지 않는다 (§1.7)', () => {
    const unloaded: GetBlock = () => UNLOADED
    const p = createPlayer(0.5, 50, 0.5)
    expect(playerColumnsLoaded(unloaded, p)).toBe(false)
    for (let i = 0; i < 60; i++) stepPlayer(p, NONE, unloaded)
    expect(p.y).toBe(50)
    // 로드되면 동결 해제 후 착지
    for (let i = 0; i < 300; i++) stepPlayer(p, NONE, flatFloor)
    expect(p.frozen).toBe(false)
    expect(p.y).toBeCloseTo(10, 2)
  })

  it('수중 — 낙하 감속 + Space 부상, 수면 근처 점프 임펄스', () => {
    const pool: GetBlock = (_x, y, _z) => (y <= 9 ? Block.Stone : y <= 20 ? Block.Water : Block.Air)
    const p = createPlayer(0.5, 15, 0.5)
    p.frozen = false
    for (let i = 0; i < 30; i++) stepPlayer(p, NONE, pool)
    expect(p.inWater).toBe(true)
    expect(p.vy).toBeGreaterThanOrEqual(-3.01) // 종단속도 제한
    const yBefore = p.y
    for (let i = 0; i < 40; i++) stepPlayer(p, { ...NONE, jump: true }, pool)
    expect(p.y).toBeGreaterThan(yBefore) // 부상
  })

  it('비행 — 중력 없음, 상승/하강', () => {
    const p = settle(flatFloor)
    p.flying = true
    for (let i = 0; i < 30; i++) stepPlayer(p, { ...NONE, jump: true }, flatFloor)
    expect(p.y).toBeGreaterThan(12)
    const high = p.y
    for (let i = 0; i < 10; i++) stepPlayer(p, NONE, flatFloor)
    expect(p.y).toBeCloseTo(high, 5) // 정지 호버
  })
})
