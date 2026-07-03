import { CHUNK_VOLUME, CHUNK_X, CHUNK_Y, CHUNK_Z } from '../core/config'

/** 청크 내 로컬 좌표 → 배열 인덱스 (PLAN.md §2.4: (y<<8)|(z<<4)|x) */
export function voxelIndex(x: number, y: number, z: number): number {
  return (y << 8) | (z << 4) | x
}

export function inChunkBounds(x: number, y: number, z: number): boolean {
  return x >= 0 && x < CHUNK_X && y >= 0 && y < CHUNK_Y && z >= 0 && z < CHUNK_Z
}

export class Chunk {
  readonly cx: number
  readonly cz: number
  readonly voxels: Uint8Array
  /** 기둥별 바이옴 id (x,z 당 1값, z*16+x). 저장 안 함 — 재생성 가능 */
  biomes: Uint8Array
  /** 수정됨 = 저장 대상 */
  dirty = false
  /** 편집 시 증가 — stale 워커 메시 결과 폐기용 (§2.8) */
  meshRevision = 0

  constructor(cx: number, cz: number, voxels?: Uint8Array, biomes?: Uint8Array) {
    this.cx = cx
    this.cz = cz
    this.voxels = voxels ?? new Uint8Array(CHUNK_VOLUME)
    this.biomes = biomes ?? new Uint8Array(CHUNK_X * CHUNK_Z)
  }

  get(x: number, y: number, z: number): number {
    return this.voxels[voxelIndex(x, y, z)]
  }

  set(x: number, y: number, z: number, id: number): void {
    this.voxels[voxelIndex(x, y, z)] = id
  }

  biomeAt(x: number, z: number): number {
    return this.biomes[z * CHUNK_X + x]
  }
}
