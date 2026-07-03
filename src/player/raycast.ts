// 복셀 DDA 레이캐스트 (Amanatides & Woo) — §1.6 블록 클래스 규칙 포함. three 비의존.

import { Block, UNLOADED, blockDef } from '../voxel/blocks'
import type { GetBlock } from './physics'

export interface RayHit {
  /** 히트한 블록 셀 */
  x: number; y: number; z: number
  id: number
  /** 히트면 법선 (인접 셀 = hit + normal) */
  nx: number; ny: number; nz: number
}

/**
 * §1.6: 고체·십자 식물 = 히트, 물 = waterTarget 일 때만 히트, 미로드 = 미스.
 * 원점이 속한 셀은 히트 대상에서 제외.
 */
export function raycast(
  getBlock: GetBlock,
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  maxDist: number,
  waterTarget = false,
): RayHit | null {
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz)
  if (len === 0) return null
  dx /= len; dy /= len; dz /= len

  let cx = Math.floor(ox), cy = Math.floor(oy), cz = Math.floor(oz)
  const originCell = `${cx},${cy},${cz}`
  const stepX = dx > 0 ? 1 : -1
  const stepY = dy > 0 ? 1 : -1
  const stepZ = dz > 0 ? 1 : -1
  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity
  const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : Infinity
  const frac = (v: number) => v - Math.floor(v)
  let tMaxX = dx > 0 ? (1 - frac(ox)) * tDeltaX : frac(ox) * tDeltaX
  let tMaxY = dy > 0 ? (1 - frac(oy)) * tDeltaY : frac(oy) * tDeltaY
  let tMaxZ = dz > 0 ? (1 - frac(oz)) * tDeltaZ : frac(oz) * tDeltaZ
  if (dx === 0) tMaxX = Infinity
  if (dy === 0) tMaxY = Infinity
  if (dz === 0) tMaxZ = Infinity

  let nx = 0, ny = 0, nz = 0
  let t = 0
  // 원점 셀 검사 생략 — 첫 스텝부터
  for (let i = 0; i < 256 && t <= maxDist; i++) {
    // 다음 경계로 전진
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      cx += stepX; t = tMaxX; tMaxX += tDeltaX; nx = -stepX; ny = 0; nz = 0
    } else if (tMaxY < tMaxZ) {
      cy += stepY; t = tMaxY; tMaxY += tDeltaY; nx = 0; ny = -stepY; nz = 0
    } else {
      cz += stepZ; t = tMaxZ; tMaxZ += tDeltaZ; nx = 0; ny = 0; nz = -stepZ
    }
    if (t > maxDist) return null
    const id = getBlock(cx, cy, cz)
    if (id === UNLOADED) return null // §1.6: 미로드 = 미스
    if (id === Block.Air) continue
    if (`${cx},${cy},${cz}` === originCell) continue
    const def = blockDef(id)
    if (def.renderClass === 'water') {
      if (waterTarget) return { x: cx, y: cy, z: cz, id, nx, ny, nz }
      continue // 물 통과
    }
    // 고체 + 십자 식물 히트
    return { x: cx, y: cy, z: cz, id, nx, ny, nz }
  }
  return null
}
