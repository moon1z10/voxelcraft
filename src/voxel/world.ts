import { CHUNK_X, CHUNK_Y, CHUNK_Z } from '../core/config'
import { Block, UNLOADED } from './blocks'
import { Chunk } from './chunk'

/** 청크 좌표 팩킹 키 — 핫패스 문자열 할당 금지 (PLAN.md §2.4). |c| ≤ 32767 */
export function packChunkKey(cx: number, cz: number): number {
  return ((cx + 0x8000) << 16) | ((cz + 0x8000) & 0xffff)
}
export function unpackChunkKey(key: number): [number, number] {
  return [((key >>> 16) & 0xffff) - 0x8000, (key & 0xffff) - 0x8000]
}
export function toChunk(v: number): number {
  return Math.floor(v / CHUNK_X)
}

export interface AffectedColumn {
  cx: number
  cz: number
  /** true = 면 이웃(동기 리메시 대상), false = 대각 이웃(차기 프레임, §2.8) */
  facing: boolean
}

export class World {
  readonly chunks = new Map<number, Chunk>()

  getChunk(cx: number, cz: number): Chunk | undefined {
    return this.chunks.get(packChunkKey(cx, cz))
  }

  setChunk(chunk: Chunk): void {
    this.chunks.set(packChunkKey(chunk.cx, chunk.cz), chunk)
  }

  removeChunk(cx: number, cz: number): void {
    this.chunks.delete(packChunkKey(cx, cz))
  }

  /** §1.6 경계 시맨틱: y 범위 밖 = 공기, 미로드 = UNLOADED 센티널 */
  getBlock(wx: number, wy: number, wz: number): number {
    if (wy < 0 || wy >= CHUNK_Y) return Block.Air
    const chunk = this.getChunk(Math.floor(wx / CHUNK_X), Math.floor(wz / CHUNK_Z))
    if (!chunk) return UNLOADED
    const lx = ((wx % CHUNK_X) + CHUNK_X) % CHUNK_X
    const lz = ((wz % CHUNK_Z) + CHUNK_Z) % CHUNK_Z
    return chunk.get(lx, wy, lz)
  }

  /**
   * 블록 설치/파괴. 성공 시 리메시 대상 기둥 목록 반환(편집 기둥 + 면 이웃 + 대각 이웃).
   * 미로드·y 범위 밖은 거부(null).
   */
  setBlock(wx: number, wy: number, wz: number, id: number): AffectedColumn[] | null {
    if (wy < 0 || wy >= CHUNK_Y) return null
    const cx = Math.floor(wx / CHUNK_X)
    const cz = Math.floor(wz / CHUNK_Z)
    const chunk = this.getChunk(cx, cz)
    if (!chunk) return null
    const lx = ((wx % CHUNK_X) + CHUNK_X) % CHUNK_X
    const lz = ((wz % CHUNK_Z) + CHUNK_Z) % CHUNK_Z
    chunk.set(lx, wy, lz, id)
    chunk.dirty = true
    chunk.meshRevision++

    const affected: AffectedColumn[] = [{ cx, cz, facing: true }]
    const west = lx === 0, east = lx === CHUNK_X - 1
    const north = lz === 0, south = lz === CHUNK_Z - 1
    if (west) affected.push({ cx: cx - 1, cz, facing: true })
    if (east) affected.push({ cx: cx + 1, cz, facing: true })
    if (north) affected.push({ cx, cz: cz - 1, facing: true })
    if (south) affected.push({ cx, cz: cz + 1, facing: true })
    // 대각 이웃 — AO가 대각 블록을 읽으므로 코너 편집 시 필요 (§2.4)
    if (west && north) affected.push({ cx: cx - 1, cz: cz - 1, facing: false })
    if (west && south) affected.push({ cx: cx - 1, cz: cz + 1, facing: false })
    if (east && north) affected.push({ cx: cx + 1, cz: cz - 1, facing: false })
    if (east && south) affected.push({ cx: cx + 1, cz: cz + 1, facing: false })
    // 영향 기둥 전체 revision 증가 (stale 워커 결과 폐기용)
    for (const a of affected) {
      if (a.cx === cx && a.cz === cz) continue
      const c = this.getChunk(a.cx, a.cz)
      if (c) c.meshRevision++
    }
    return affected
  }
}
