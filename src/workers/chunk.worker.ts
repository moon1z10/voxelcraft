// 청크 워커 — 지형 생성(GEN) + 스트리밍 메싱(MESH) (PLAN.md §2.8)

import { Generator } from '../worldgen/terrain'
import { meshChunk } from '../meshing/mesher'

interface InitMsg { type: 'init'; seed: number }
interface GenMsg { type: 'gen'; cx: number; cz: number }
interface MeshMsg { type: 'mesh'; cx: number; cz: number; revision: number; padded: ArrayBuffer; biomes: ArrayBuffer }
type InMsg = InitMsg | GenMsg | MeshMsg

let gen: Generator | null = null

self.onmessage = (e: MessageEvent<InMsg>) => {
  const msg = e.data
  if (msg.type === 'init') {
    gen = new Generator(msg.seed)
    return
  }
  if (msg.type === 'gen') {
    if (!gen) return
    const { voxels, biomes } = gen.generateChunk(msg.cx, msg.cz)
    self.postMessage(
      { type: 'gen', cx: msg.cx, cz: msg.cz, voxels: voxels.buffer, biomes: biomes.buffer },
      { transfer: [voxels.buffer, biomes.buffer] },
    )
    return
  }
  if (msg.type === 'mesh') {
    const padded = new Uint8Array(msg.padded)
    const biomes = new Uint8Array(msg.biomes)
    const m = meshChunk(padded, biomes)
    const transfer: ArrayBuffer[] = []
    for (const b of [m.opaque, m.cutout, m.water]) {
      transfer.push(b.positions.buffer as ArrayBuffer, b.uvs.buffer as ArrayBuffer, b.colors.buffer as ArrayBuffer, b.indices.buffer as ArrayBuffer)
    }
    self.postMessage({ type: 'mesh', cx: msg.cx, cz: msg.cz, revision: msg.revision, mesh: m }, { transfer })
  }
}
