// IndexedDB 저장 계층 (PLAN.md §2.11) — three·DOM 비의존 (indexedDB 전역만 사용)

import { CHUNK_CODEC_VERSION } from '../core/config'

const DB_NAME = 'voxelcraft'
const DB_VERSION = 1

export interface ChunkRecord {
  v: number // 청크 코덱 버전
  raw: boolean
  data: Uint8Array
}

export interface MetaRecord {
  saveVersion: number
  worldgenVersion: number
  seed: number
  spawn: { x: number; y: number; z: number }
  player: { x: number; y: number; z: number; yaw: number; pitch: number; fly: boolean }
  hotbar: number[]
  selectedSlot: number
  timeTicks: number
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

export class SaveStore {
  private db: IDBDatabase | null = null

  async open(): Promise<void> {
    this.db = await new Promise((resolve, reject) => {
      const r = indexedDB.open(DB_NAME, DB_VERSION)
      r.onupgradeneeded = () => {
        const db = r.result
        if (!db.objectStoreNames.contains('chunks')) db.createObjectStore('chunks')
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta')
      }
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
  }

  private store(name: string, mode: IDBTransactionMode): IDBObjectStore {
    if (!this.db) throw new Error('DB not open')
    return this.db.transaction(name, mode).objectStore(name)
  }

  async loadChunk(cx: number, cz: number): Promise<ChunkRecord | null> {
    const rec = await req(this.store('chunks', 'readonly').get(`${cx},${cz}`))
    return (rec as ChunkRecord | undefined) ?? null
  }

  /** 더티 청크 일괄 저장 — 단일 트랜잭션 */
  async saveChunks(entries: Array<{ cx: number; cz: number; rec: ChunkRecord }>): Promise<void> {
    if (!this.db || entries.length === 0) return
    await new Promise<void>((resolve, reject) => {
      const tx = this.db!.transaction('chunks', 'readwrite')
      const store = tx.objectStore('chunks')
      for (const e of entries) store.put(e.rec, `${e.cx},${e.cz}`)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      // pagehide 최선노력 커밋 (§2.11)
      if (typeof tx.commit === 'function') tx.commit()
    })
  }

  async loadMeta(): Promise<MetaRecord | null> {
    const rec = await req(this.store('meta', 'readonly').get('meta'))
    return (rec as MetaRecord | undefined) ?? null
  }

  async saveMeta(meta: MetaRecord): Promise<void> {
    if (!this.db) return
    await new Promise<void>((resolve, reject) => {
      const tx = this.db!.transaction('meta', 'readwrite')
      tx.objectStore('meta').put(meta, 'meta')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      if (typeof tx.commit === 'function') tx.commit()
    })
  }

  /** 새 월드 — 전체 초기화 */
  async clearAll(): Promise<void> {
    if (!this.db) return
    await new Promise<void>((resolve, reject) => {
      const tx = this.db!.transaction(['chunks', 'meta'], 'readwrite')
      tx.objectStore('chunks').clear()
      tx.objectStore('meta').clear()
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  }

  async allChunks(): Promise<Array<{ key: string; rec: ChunkRecord }>> {
    const store = this.store('chunks', 'readonly')
    const keys = (await req(store.getAllKeys())) as string[]
    const out: Array<{ key: string; rec: ChunkRecord }> = []
    const store2 = this.store('chunks', 'readonly')
    for (const key of keys) {
      const rec = (await req(store2.get(key))) as ChunkRecord
      out.push({ key, rec })
    }
    return out
  }
}

export function makeChunkRecord(raw: boolean, data: Uint8Array): ChunkRecord {
  return { v: CHUNK_CODEC_VERSION, raw, data }
}
