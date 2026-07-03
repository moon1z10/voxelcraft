// 월드 파일 내보내기/가져오기 (PLAN.md §2.11)
// .vcworld = gzip(JSON { fileVersion, meta, chunks[{key,v,raw,data:base64}] })
// data 는 IDB 의 RLE/raw 바이트를 재인코딩 없이 그대로 — import 후 해시 동일성 보장.

import { FILE_VERSION, WORLDGEN_VERSION } from '../core/config'
import type { ChunkRecord, MetaRecord } from './db'

export interface ExportFile {
  fileVersion: number
  meta: MetaRecord
  chunks: Array<{ key: string; v: number; raw: boolean; data: string }>
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(bin)
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function pipeThrough(bytes: Uint8Array, stream: ReadableWritablePair<Uint8Array, BufferSource>): Promise<Uint8Array> {
  const src = new Blob([bytes as BlobPart]).stream().pipeThrough(stream)
  const buf = await new Response(src).arrayBuffer()
  return new Uint8Array(buf)
}

export async function buildExport(
  meta: MetaRecord,
  chunks: Array<{ key: string; rec: ChunkRecord }>,
): Promise<Uint8Array> {
  const file: ExportFile = {
    fileVersion: FILE_VERSION,
    meta,
    chunks: chunks.map((c) => ({ key: c.key, v: c.rec.v, raw: c.rec.raw, data: bytesToBase64(c.rec.data) })),
  }
  const json = new TextEncoder().encode(JSON.stringify(file))
  return pipeThrough(json, new CompressionStream('gzip'))
}

/** import 정책 (§2.11): fileVersion 미지원 거부, worldgenVersion 불일치 거부 */
export async function parseImport(bytes: Uint8Array): Promise<{ meta: MetaRecord; chunks: Array<{ key: string; rec: ChunkRecord }> }> {
  const json = await pipeThrough(bytes, new DecompressionStream('gzip'))
  const file = JSON.parse(new TextDecoder().decode(json)) as ExportFile
  if (file.fileVersion !== FILE_VERSION) {
    throw new Error(`지원하지 않는 파일 버전 (${file.fileVersion})`)
  }
  if (file.meta.worldgenVersion !== WORLDGEN_VERSION) {
    throw new Error(
      `지형 생성기 버전 불일치 (파일 v${file.meta.worldgenVersion} ≠ 게임 v${WORLDGEN_VERSION}) — 미수정 지형이 달라져 월드가 손상되므로 가져오기를 거부합니다`,
    )
  }
  return {
    meta: file.meta,
    chunks: file.chunks.map((c) => ({ key: c.key, rec: { v: c.v, raw: c.raw, data: base64ToBytes(c.data) } })),
  }
}
