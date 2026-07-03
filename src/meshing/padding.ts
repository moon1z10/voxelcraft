// 메싱 입력 패딩 조립 (PLAN.md §2.8): 청크 + 8이웃 테두리 → 18×128×18
import { CHUNK_X, CHUNK_Y, CHUNK_Z } from '../core/config'
import { UNLOADED } from '../voxel/blocks'
import { voxelIndex } from '../voxel/chunk'

export const PAD_X = CHUNK_X + 2
export const PAD_Z = CHUNK_Z + 2

/** 패딩 배열 인덱스 — x,z ∈ 0..17 (로컬 -1..16) */
export function paddedIndex(x: number, y: number, z: number): number {
  return (y * PAD_Z + z) * PAD_X + x
}

/**
 * 3×3 이웃 복셀 배열에서 패딩 조립. neighbors[(dz+1)*3+(dx+1)] = 복셀 or null(미생성 → UNLOADED).
 * 중심(1,1)은 필수.
 */
export function assemblePadded(neighbors: ReadonlyArray<Uint8Array | null>): Uint8Array {
  const padded = new Uint8Array(PAD_X * CHUNK_Y * PAD_Z)
  for (let pz = 0; pz < PAD_Z; pz++) {
    const wz = pz - 1
    const dcz = Math.floor(wz / CHUNK_Z)
    const lz = wz - dcz * CHUNK_Z
    for (let px = 0; px < PAD_X; px++) {
      const wx = px - 1
      const dcx = Math.floor(wx / CHUNK_X)
      const lx = wx - dcx * CHUNK_X
      const src = neighbors[(dcz + 1) * 3 + (dcx + 1)]
      if (!src) {
        for (let y = 0; y < CHUNK_Y; y++) padded[paddedIndex(px, y, pz)] = UNLOADED
      } else {
        for (let y = 0; y < CHUNK_Y; y++) {
          padded[paddedIndex(px, y, pz)] = src[voxelIndex(lx, y, lz)]
        }
      }
    }
  }
  return padded
}
