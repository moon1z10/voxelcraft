// 청크 스트리밍 (PLAN.md §2.8) — IDB 우선 로드 → GEN 워커 → 8이웃 게이팅 → MESH 워커 → 업로드 예산
// stale 결과 폐기(meshRevision), 편집은 메인 스레드 동기 리메시(면 이웃) + 대각 차기 프레임.

import { CHUNK_VOLUME, RADIUS_GEN, RADIUS_MESH, RADIUS_UNLOAD } from '../core/config'
import { Chunk } from '../voxel/chunk'
import { World, packChunkKey, unpackChunkKey, type AffectedColumn } from '../voxel/world'
import { Generator } from '../worldgen/terrain'
import { assemblePadded } from '../meshing/padding'
import { meshChunk, type ChunkMeshData } from '../meshing/mesher'
import { decodeChunk } from '../persist/rle'
import type { SaveStore } from '../persist/db'
import { makeChunkRecord } from '../persist/db'
import { encodeChunk } from '../persist/rle'
import type { ChunkRenderer } from './chunkRenderer'
import ChunkWorker from '../workers/chunk.worker?worker'

interface MeshResultMsg {
  type: 'mesh'; cx: number; cz: number; revision: number; mesh: ChunkMeshData
}
interface GenResultMsg {
  type: 'gen'; cx: number; cz: number; voxels: ArrayBuffer; biomes: ArrayBuffer
}

const DISPATCH_BUDGET = 2 // 패딩 조립+디스패치 /frame (§2.8)
const UPLOAD_BUDGET = 2 // GPU 업로드 /frame

export class ChunkManager {
  readonly world: World
  private readonly gen: Generator
  private readonly store: SaveStore
  private readonly renderer: ChunkRenderer
  private readonly workers: Worker[] = []
  private nextWorker = 0

  private readonly loading = new Set<number>() // IDB 조회 중
  private readonly genPending = new Set<number>() // 워커 생성 중
  private readonly meshQueue = new Set<number>()
  private readonly meshInFlight = new Map<number, number>() // key → revision
  private readonly meshed = new Set<number>()
  private uploadQueue: Array<{ cx: number; cz: number; revision: number; mesh: ChunkMeshData }> = []
  private deferredRemesh = new Set<number>() // 대각 이웃 — 차기 프레임 동기 리메시

  private pcx = 0
  private pcz = 0

  constructor(world: World, gen: Generator, store: SaveStore, renderer: ChunkRenderer, workerCount: number) {
    this.world = world
    this.gen = gen
    this.store = store
    this.renderer = renderer
    const n = Math.max(1, workerCount)
    for (let i = 0; i < n; i++) {
      const w = new ChunkWorker()
      w.postMessage({ type: 'init', seed: gen.seed })
      w.onmessage = (e: MessageEvent<MeshResultMsg | GenResultMsg>) => this.onWorkerMessage(e.data)
      this.workers.push(w)
    }
  }

  private worker(): Worker {
    this.nextWorker = (this.nextWorker + 1) % this.workers.length
    return this.workers[this.nextWorker]
  }

  /** 매 틱 호출 — 플레이어 청크 기준 스트리밍 관리 */
  update(px: number, pz: number): void {
    this.pcx = Math.floor(px / 16)
    this.pcz = Math.floor(pz / 16)

    this.ensureColumns()
    this.processDeferredRemesh()
    this.dispatchMeshJobs()
    this.applyUploads()
    this.unloadFar()
  }

  private ensureColumns(): void {
    for (let dz = -RADIUS_GEN; dz <= RADIUS_GEN; dz++) {
      for (let dx = -RADIUS_GEN; dx <= RADIUS_GEN; dx++) {
        const cx = this.pcx + dx
        const cz = this.pcz + dz
        const key = packChunkKey(cx, cz)
        if (this.world.chunks.has(key) || this.loading.has(key) || this.genPending.has(key)) continue
        this.loading.add(key)
        // IDB 우선 로드 (§2.8) — 히트면 사용, 미스면 GEN
        this.store.loadChunk(cx, cz).then(
          (rec) => {
            this.loading.delete(key)
            if (rec) {
              const voxels = decodeChunk({ raw: rec.raw, data: new Uint8Array(rec.data) }, CHUNK_VOLUME)
              const chunk = new Chunk(cx, cz, voxels)
              chunk.dirty = false // 저장본과 동일 — 편집 시에만 다시 더티
              this.recomputeBiomes(chunk)
              this.world.setChunk(chunk)
              this.onChunkReady(cx, cz)
            } else {
              this.genPending.add(key)
              this.worker().postMessage({ type: 'gen', cx, cz })
            }
          },
          () => {
            // IDB 실패 → 생성으로 폴백
            this.loading.delete(key)
            this.genPending.add(key)
            this.worker().postMessage({ type: 'gen', cx, cz })
          },
        )
      }
    }
  }

  /** IDB 히트 시 바이옴은 바이옴 패스만 재계산 (§2.8 — 저장 안 하므로) */
  private recomputeBiomes(chunk: Chunk): void {
    for (let z = 0; z < 16; z++)
      for (let x = 0; x < 16; x++)
        chunk.biomes[z * 16 + x] = this.gen.biomeAt(chunk.cx * 16 + x, chunk.cz * 16 + z)
  }

  private onWorkerMessage(msg: MeshResultMsg | GenResultMsg): void {
    if (msg.type === 'gen') {
      const key = packChunkKey(msg.cx, msg.cz)
      this.genPending.delete(key)
      if (this.dist(msg.cx, msg.cz) > RADIUS_UNLOAD) return // 이미 관심 밖
      if (this.world.chunks.has(key)) return
      const chunk = new Chunk(msg.cx, msg.cz, new Uint8Array(msg.voxels), new Uint8Array(msg.biomes))
      this.world.setChunk(chunk)
      this.onChunkReady(msg.cx, msg.cz)
      return
    }
    // mesh 결과 — stale 폐기 (§2.8)
    const key = packChunkKey(msg.cx, msg.cz)
    this.meshInFlight.delete(key)
    const chunk = this.world.getChunk(msg.cx, msg.cz)
    if (!chunk) return
    if (chunk.meshRevision !== msg.revision) {
      this.meshQueue.add(key) // 재큐잉
      return
    }
    this.uploadQueue.push({ cx: msg.cx, cz: msg.cz, revision: msg.revision, mesh: msg.mesh })
  }

  /** 청크 준비 완료 → 자신+이웃의 메시 자격 재평가 (8이웃 게이팅) */
  private onChunkReady(cx: number, cz: number): void {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        this.maybeQueueMesh(cx + dx, cz + dz)
      }
    }
  }

  private maybeQueueMesh(cx: number, cz: number): void {
    const key = packChunkKey(cx, cz)
    if (this.meshed.has(key) || this.meshQueue.has(key) || this.meshInFlight.has(key)) return
    if (this.dist(cx, cz) > RADIUS_MESH) return
    if (!this.neighborsReady(cx, cz)) return
    this.meshQueue.add(key)
  }

  private neighborsReady(cx: number, cz: number): boolean {
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++)
        if (!this.world.chunks.has(packChunkKey(cx + dx, cz + dz))) return false
    return true
  }

  private dispatchMeshJobs(): void {
    if (this.meshQueue.size === 0) return
    // 우선순위: 카메라 청크 거리 asc (§2.8 — 프러스텀 우선은 미구현, 거리만)
    const sorted = [...this.meshQueue].sort((a, b) => this.keyDist(a) - this.keyDist(b))
    let dispatched = 0
    for (const key of sorted) {
      if (dispatched >= DISPATCH_BUDGET) break
      const [cx, cz] = unpackChunkKey(key)
      if (this.dist(cx, cz) > RADIUS_MESH) { this.meshQueue.delete(key); continue }
      const chunk = this.world.getChunk(cx, cz)
      if (!chunk || !this.neighborsReady(cx, cz)) { this.meshQueue.delete(key); continue }
      const padded = this.assembleFor(cx, cz)
      const biomes = new Uint8Array(chunk.biomes) // 복사 (transfer 안전)
      this.meshQueue.delete(key)
      this.meshInFlight.set(key, chunk.meshRevision)
      this.worker().postMessage(
        { type: 'mesh', cx, cz, revision: chunk.meshRevision, padded: padded.buffer, biomes: biomes.buffer },
        { transfer: [padded.buffer, biomes.buffer] },
      )
      dispatched++
    }
  }

  private assembleFor(cx: number, cz: number): Uint8Array {
    const neighbors: Array<Uint8Array | null> = []
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++)
        neighbors.push(this.world.getChunk(cx + dx, cz + dz)?.voxels ?? null)
    return assemblePadded(neighbors)
  }

  private applyUploads(): void {
    let uploaded = 0
    while (this.uploadQueue.length > 0 && uploaded < UPLOAD_BUDGET) {
      const item = this.uploadQueue.shift()!
      const chunk = this.world.getChunk(item.cx, item.cz)
      if (!chunk) continue
      if (chunk.meshRevision !== item.revision) {
        this.meshQueue.add(packChunkKey(item.cx, item.cz))
        continue
      }
      this.renderer.setChunkMesh(item.cx, item.cz, item.mesh)
      this.meshed.add(packChunkKey(item.cx, item.cz))
      uploaded++
    }
  }

  private unloadFar(): void {
    for (const [key, chunk] of this.world.chunks) {
      const d = this.dist(chunk.cx, chunk.cz)
      if (d > RADIUS_UNLOAD) {
        if (chunk.dirty) {
          // 폐기 전 저장 — 데이터 복사로 완료 타이밍과 무관하게 안전
          const enc = encodeChunk(chunk.voxels)
          void this.store.saveChunks([{ cx: chunk.cx, cz: chunk.cz, rec: makeChunkRecord(enc.raw, enc.data) }])
        }
        this.renderer.removeChunkMesh(chunk.cx, chunk.cz)
        this.meshed.delete(key)
        this.meshQueue.delete(key)
        this.world.chunks.delete(key)
      } else if (d > RADIUS_MESH + 1 && this.meshed.has(key)) {
        // 히스테리시스 링 — 지오메트리만 해제, 복셀 유지 (§2.12)
        this.renderer.removeChunkMesh(chunk.cx, chunk.cz)
        this.meshed.delete(key)
      }
    }
  }

  /** 편집 리메시 (§2.8): 면 이웃 = 동기, 대각 = 차기 프레임 */
  applyEdit(affected: AffectedColumn[]): void {
    for (const a of affected) {
      const key = packChunkKey(a.cx, a.cz)
      if (a.facing) this.syncRemesh(a.cx, a.cz)
      else this.deferredRemesh.add(key)
    }
  }

  private syncRemesh(cx: number, cz: number): void {
    const chunk = this.world.getChunk(cx, cz)
    if (!chunk) return
    if (!this.neighborsReady(cx, cz)) return
    const key = packChunkKey(cx, cz)
    if (this.dist(cx, cz) > RADIUS_MESH) return
    const padded = this.assembleFor(cx, cz)
    const mesh = meshChunk(padded, chunk.biomes)
    this.renderer.setChunkMesh(cx, cz, mesh)
    this.meshed.add(key)
    this.meshInFlight.delete(key) // in-flight 워커 결과는 revision 불일치로 자연 폐기
    this.meshQueue.delete(key)
  }

  private processDeferredRemesh(): void {
    if (this.deferredRemesh.size === 0) return
    const batch = this.deferredRemesh
    this.deferredRemesh = new Set()
    for (const key of batch) {
      const [cx, cz] = unpackChunkKey(key)
      this.syncRemesh(cx, cz)
    }
  }

  private dist(cx: number, cz: number): number {
    return Math.max(Math.abs(cx - this.pcx), Math.abs(cz - this.pcz))
  }
  private keyDist(key: number): number {
    const [cx, cz] = unpackChunkKey(key)
    const dx = cx - this.pcx, dz = cz - this.pcz
    return dx * dx + dz * dz
  }

  // ---- 상태 관측 (F3·테스트 훅) ----
  get loadedColumnCount(): number { return this.world.chunks.size }
  get queueDepth(): number {
    return this.loading.size + this.genPending.size + this.meshQueue.size + this.meshInFlight.size + this.uploadQueue.length
  }
  isIdle(): boolean { return this.queueDepth === 0 }
  isMeshed(cx: number, cz: number): boolean { return this.meshed.has(packChunkKey(cx, cz)) }

  /** 반경 내 생성+메시 완료 대기 (테스트 훅, §2.9) */
  async waitForChunks(cx: number, cz: number, r: number, timeoutMs = 60_000): Promise<void> {
    const t0 = performance.now()
    for (;;) {
      let done = true
      for (let dz = -r; dz <= r && done; dz++) {
        for (let dx = -r; dx <= r && done; dx++) {
          const key = packChunkKey(cx + dx, cz + dz)
          if (!this.world.chunks.has(key)) done = false
          else if (Math.max(Math.abs(cx + dx - this.pcx), Math.abs(cz + dz - this.pcz)) <= RADIUS_MESH && !this.meshed.has(key)) done = false
        }
      }
      if (done) return
      if (performance.now() - t0 > timeoutMs) throw new Error('waitForChunks 타임아웃')
      await new Promise((res) => setTimeout(res, 50))
    }
  }

  async awaitChunksIdle(timeoutMs = 60_000): Promise<void> {
    const t0 = performance.now()
    while (!this.isIdle()) {
      if (performance.now() - t0 > timeoutMs) throw new Error('awaitChunksIdle 타임아웃')
      await new Promise((res) => setTimeout(res, 50))
    }
  }

  /** 더티 청크 인코딩 목록 (저장 플러시용) */
  collectDirty(): Array<{ cx: number; cz: number; rec: ReturnType<typeof makeChunkRecord> }> {
    const out: Array<{ cx: number; cz: number; rec: ReturnType<typeof makeChunkRecord> }> = []
    for (const chunk of this.world.chunks.values()) {
      if (!chunk.dirty) continue
      const enc = encodeChunk(chunk.voxels)
      out.push({ cx: chunk.cx, cz: chunk.cz, rec: makeChunkRecord(enc.raw, enc.data) })
    }
    return out
  }
  markClean(): void {
    for (const chunk of this.world.chunks.values()) chunk.dirty = false
  }
}
