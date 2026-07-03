// 플레이어 AABB 물리 (PLAN.md §1.5, §2.9) — 고정 스텝, 축 분리 스윕 충돌. three 비의존.

import {
  FLY_SPEED, GRAVITY, JUMP_VELOCITY, PLAYER_EYE, PLAYER_HEIGHT, PLAYER_WIDTH,
  SPRINT_SPEED, STEP, WALK_SPEED,
} from '../core/config'
import { Block, UNLOADED, blockDef } from '../voxel/blocks'

const HW = PLAYER_WIDTH / 2
const EPS = 1e-3

export interface MoveIntents {
  forward: boolean
  back: boolean
  left: boolean
  right: boolean
  jump: boolean
  down: boolean // 비행 하강 (Shift)
  sprint: boolean
}

export interface PlayerState {
  x: number; y: number; z: number // 발 중심
  vx: number; vy: number; vz: number
  yaw: number // 라디안, 0 = -Z 방향
  pitch: number
  onGround: boolean
  flying: boolean
  /** 스폰/텔레포트 직후 청크 상주 전 물리 동결 (§1.7) */
  frozen: boolean
  inWater: boolean
  eyeInWater: boolean
}

export function createPlayer(x: number, y: number, z: number): PlayerState {
  return {
    x, y, z, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0,
    onGround: false, flying: false, frozen: true, inWater: false, eyeInWater: false,
  }
}

export type GetBlock = (x: number, y: number, z: number) => number

/** §1.6: 미로드 = 고체 취급(진입 차단) */
function isSolidForPhysics(id: number): boolean {
  if (id === UNLOADED) return true
  return blockDef(id).solid
}

function collides(getBlock: GetBlock, x: number, y: number, z: number): boolean {
  const x0 = Math.floor(x - HW), x1 = Math.floor(x + HW)
  const y0 = Math.floor(y), y1 = Math.floor(y + PLAYER_HEIGHT)
  const z0 = Math.floor(z - HW), z1 = Math.floor(z + HW)
  for (let by = y0; by <= y1; by++)
    for (let bz = z0; bz <= z1; bz++)
      for (let bx = x0; bx <= x1; bx++)
        if (isSolidForPhysics(getBlock(bx, by, bz))) return true
  return false
}

/** AABB가 걸친 기둥이 모두 로드됐는지 (물리 동결 해제 조건) */
export function playerColumnsLoaded(getBlock: GetBlock, s: PlayerState): boolean {
  for (const dx of [-HW, HW])
    for (const dz of [-HW, HW])
      if (getBlock(Math.floor(s.x + dx), 0, Math.floor(s.z + dz)) === UNLOADED) return false
  return true
}

/** 스폰 셀이 막혀 있으면 위로 밀어올림 (§1.7) */
export function pushUpIfStuck(getBlock: GetBlock, s: PlayerState): void {
  let guard = 0
  while (collides(getBlock, s.x, s.y, s.z) && guard++ < 128) s.y += 1
}

function waterAt(getBlock: GetBlock, x: number, y: number, z: number): boolean {
  return getBlock(Math.floor(x), Math.floor(y), Math.floor(z)) === Block.Water
}

/** 1틱 물리. dt = STEP 고정 (결정성) */
export function stepPlayer(s: PlayerState, intents: MoveIntents, getBlock: GetBlock): void {
  if (s.frozen) {
    if (playerColumnsLoaded(getBlock, s)) {
      pushUpIfStuck(getBlock, s)
      s.frozen = false
    } else return
  }

  // 물 판정
  s.inWater = waterAt(getBlock, s.x, s.y + 0.4, s.z) || waterAt(getBlock, s.x, s.y + 1.0, s.z)
  s.eyeInWater = waterAt(getBlock, s.x, s.y + PLAYER_EYE, s.z)

  // 이동 방향 (yaw 기준) — sin/cos 는 물리 계층에서 허용 (worldgen 만 금지)
  const sinY = Math.sin(s.yaw), cosY = Math.cos(s.yaw)
  let mx = 0, mz = 0
  if (intents.forward) { mx -= sinY; mz -= cosY }
  if (intents.back) { mx += sinY; mz += cosY }
  if (intents.left) { mx -= cosY; mz += sinY }
  if (intents.right) { mx += cosY; mz -= sinY }
  const mlen = Math.sqrt(mx * mx + mz * mz)
  if (mlen > 0) { mx /= mlen; mz /= mlen }

  if (s.flying) {
    const speed = FLY_SPEED
    s.vx = mx * speed
    s.vz = mz * speed
    s.vy = intents.jump ? speed * 0.8 : intents.down ? -speed * 0.8 : 0
  } else if (s.inWater) {
    const speed = WALK_SPEED * 0.5
    s.vx = mx * speed
    s.vz = mz * speed
    s.vy += GRAVITY * 0.35 * STEP
    if (s.vy < -3) s.vy = -3 // 수중 낙하 종단속도
    if (intents.jump) {
      // 수면 근처면 점프급 임펄스 (물가 턱 오르기, §1.1)
      const nearSurface = !waterAt(getBlock, s.x, s.y + PLAYER_EYE + 0.35, s.z)
      s.vy = nearSurface ? JUMP_VELOCITY * 0.75 : 3.2
    }
  } else {
    const speed = intents.sprint ? SPRINT_SPEED : WALK_SPEED
    s.vx = mx * speed
    s.vz = mz * speed
    s.vy += GRAVITY * STEP
    if (s.vy < -60) s.vy = -60
    if (intents.jump && s.onGround) s.vy = JUMP_VELOCITY
  }

  moveWithCollision(s, getBlock, s.vx * STEP, s.vy * STEP, s.vz * STEP)
}

/** 축 분리 이동+충돌 (X→Z→Y) */
export function moveWithCollision(s: PlayerState, getBlock: GetBlock, dx: number, dy: number, dz: number): void {
  // X
  if (dx !== 0) {
    s.x += dx
    if (collides(getBlock, s.x, s.y, s.z)) {
      const edge = dx > 0 ? Math.floor(s.x + HW) - HW - EPS : Math.floor(s.x - HW) + 1 + HW + EPS
      s.x = edge
      s.vx = 0
    }
  }
  // Z
  if (dz !== 0) {
    s.z += dz
    if (collides(getBlock, s.x, s.y, s.z)) {
      const edge = dz > 0 ? Math.floor(s.z + HW) - HW - EPS : Math.floor(s.z - HW) + 1 + HW + EPS
      s.z = edge
      s.vz = 0
    }
  }
  // Y
  s.onGround = false
  if (dy !== 0) {
    s.y += dy
    if (collides(getBlock, s.x, s.y, s.z)) {
      if (dy < 0) {
        s.y = Math.floor(s.y) + 1
        s.onGround = true
      } else {
        s.y = Math.floor(s.y + PLAYER_HEIGHT) - PLAYER_HEIGHT - EPS
      }
      s.vy = 0
    }
  } else {
    // 정지 상태에서도 접지 판정 유지
    s.y -= EPS * 2
    if (collides(getBlock, s.x, s.y, s.z)) s.onGround = true
    s.y += EPS * 2
  }
}
