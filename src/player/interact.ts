// 블록 상호작용 규칙 (PLAN.md §1.6) — 파괴/설치/픽. three 비의존.

import { PLAYER_HEIGHT, PLAYER_WIDTH, REACH } from '../core/config'
import { Block, blockDef } from '../voxel/blocks'
import type { GetBlock, PlayerState } from './physics'
import { raycast, type RayHit } from './raycast'

export interface EditResult {
  x: number; y: number; z: number
  placed: number // Block.Air = 파괴
}

export function eyeOf(s: PlayerState): [number, number, number] {
  return [s.x, s.y + 1.62, s.z]
}

export function lookDir(s: PlayerState): [number, number, number] {
  const cp = Math.cos(s.pitch)
  return [-Math.sin(s.yaw) * cp, Math.sin(s.pitch), -Math.cos(s.yaw) * cp]
}

export function aimRay(getBlock: GetBlock, s: PlayerState, holdingWater: boolean): RayHit | null {
  const [ox, oy, oz] = eyeOf(s)
  const [dx, dy, dz] = lookDir(s)
  return raycast(getBlock, ox, oy, oz, dx, dy, dz, REACH, holdingWater)
}

/** 파괴 시도 — 성공 시 편집 목록 반환 (지지 파괴 연쇄 포함) */
export function tryBreak(getBlock: GetBlock, s: PlayerState, holdingWater: boolean): EditResult[] | null {
  const hit = aimRay(getBlock, s, holdingWater)
  if (!hit) return null
  const def = blockDef(hit.id)
  if (def.renderClass === 'water') {
    // 물 제거 — 물 선택 중일 때만 타겟됨 (§1.6)
    return [{ x: hit.x, y: hit.y, z: hit.z, placed: Block.Air }]
  }
  if (!def.breakable) return null
  const edits: EditResult[] = [{ x: hit.x, y: hit.y, z: hit.z, placed: Block.Air }]
  // 지지 파괴: 위가 십자 식물이면 함께 제거 (§1.6)
  const above = getBlock(hit.x, hit.y + 1, hit.z)
  if (blockDef(above).renderClass === 'cross') {
    edits.push({ x: hit.x, y: hit.y + 1, z: hit.z, placed: Block.Air })
  }
  return edits
}

/** 설치 시도 — §1.6 규칙 전체 적용 */
export function tryPlace(getBlock: GetBlock, s: PlayerState, blockId: number): EditResult | null {
  const def = blockDef(blockId)
  if (!def.placeable) return null
  const holdingWater = blockId === Block.Water
  const hit = aimRay(getBlock, s, holdingWater)
  if (!hit) return null

  // 대상 셀: 히트 블록이 replaceable(식물·물)이면 치환, 아니면 히트면 인접 셀
  const hitDef = blockDef(hit.id)
  let tx: number, ty: number, tz: number
  if (hitDef.replaceable && hitDef.renderClass !== 'water') {
    tx = hit.x; ty = hit.y; tz = hit.z
  } else {
    tx = hit.x + hit.nx; ty = hit.y + hit.ny; tz = hit.z + hit.nz
  }

  const target = getBlock(tx, ty, tz)
  if (!blockDef(target).replaceable) return null // 공기·물·식물만 치환 가능
  if (target === blockId) return null

  // 십자 식물 지지 조건 (§1.6): 아래가 지정 흙류, 물속·공중 거부
  if (def.supportOn) {
    const below = getBlock(tx, ty - 1, tz)
    if (!def.supportOn.includes(below)) return null
    if (target === Block.Water) return null
  }

  // 고체 블록은 플레이어 AABB 와 겹치면 거부 (§1.1)
  if (def.solid && intersectsPlayer(s, tx, ty, tz)) return null

  return { x: tx, y: ty, z: tz, placed: blockId }
}

export function intersectsPlayer(s: PlayerState, bx: number, by: number, bz: number): boolean {
  const hw = PLAYER_WIDTH / 2
  return (
    bx + 1 > s.x - hw && bx < s.x + hw &&
    by + 1 > s.y && by < s.y + PLAYER_HEIGHT &&
    bz + 1 > s.z - hw && bz < s.z + hw
  )
}

/** 블록 픽 (§1.1): 핫바 내 존재 → 선택 전환, 없으면 현재 칸 교체 */
export function pickBlock(
  getBlock: GetBlock, s: PlayerState, hotbar: number[], selected: number,
): { hotbar: number[]; selected: number } | null {
  const hit = aimRay(getBlock, s, false)
  if (!hit) return null
  const def = blockDef(hit.id)
  if (!def.placeable) return null
  const existing = hotbar.indexOf(hit.id)
  if (existing >= 0) return { hotbar, selected: existing }
  const next = hotbar.slice()
  next[selected] = hit.id
  return { hotbar: next, selected }
}
