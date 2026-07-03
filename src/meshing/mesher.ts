// 면 컬링 메셔 (PLAN.md §2.5) — 순수 함수, 워커 안전
// 정점색 = 면 셰이딩 × AO × 바이옴 틴트 (언릿 베이크). AO = 정점당 3샘플 + 쿼드 대각선 플립.

import { CHUNK_X, CHUNK_Y, CHUNK_Z } from '../core/config'
import { Block, blockDef, isOpaque } from '../voxel/blocks'
import { TILE_INDEX } from '../textures/tiles'
import { PAD_X, PAD_Z, paddedIndex } from './padding'

export interface MeshBuffers {
  positions: Float32Array
  uvs: Float32Array
  colors: Uint8Array // rgb, normalized
  indices: Uint32Array
}

export interface ChunkMeshData {
  opaque: MeshBuffers
  cutout: MeshBuffers
  water: MeshBuffers
  /** 방출된 지오메트리의 y 범위 (boundingSphere 용) */
  yMin: number
  yMax: number
}

// 바이옴 틴트 (리니어 공간 근사값 — 정점색은 리니어로 해석됨, §2.5)
const BIOME_TINTS: readonly (readonly [number, number, number])[] = [
  [0.22, 0.55, 0.11], // 평원
  [0.38, 0.35, 0.12], // 사막
  [0.30, 0.48, 0.30], // 설산
]

// 면 셰이딩 상수 (태양 방위와 무관, §2.5)
const SHADE_TOP = 1.0
const SHADE_BOTTOM = 0.5
const SHADE_Z = 0.8
const SHADE_X = 0.6

const AO_COEF = [0.45, 0.6, 0.8, 1.0] as const

interface FaceCorner {
  pos: readonly [number, number, number]
  uv: readonly [number, number]
}

interface FaceDef {
  dir: readonly [number, number, number]
  corners: readonly FaceCorner[]
  shade: number
}

// three.js fundamentals 복셀 지오메트리 면 테이블 (CCW, 스트립 순서 — 인덱스 0,1,2 / 2,1,3)
const FACES: readonly FaceDef[] = [
  { dir: [-1, 0, 0], shade: SHADE_X, corners: [
    { pos: [0, 1, 0], uv: [0, 1] }, { pos: [0, 0, 0], uv: [0, 0] },
    { pos: [0, 1, 1], uv: [1, 1] }, { pos: [0, 0, 1], uv: [1, 0] } ] },
  { dir: [1, 0, 0], shade: SHADE_X, corners: [
    { pos: [1, 1, 1], uv: [0, 1] }, { pos: [1, 0, 1], uv: [0, 0] },
    { pos: [1, 1, 0], uv: [1, 1] }, { pos: [1, 0, 0], uv: [1, 0] } ] },
  { dir: [0, -1, 0], shade: SHADE_BOTTOM, corners: [
    { pos: [1, 0, 1], uv: [1, 0] }, { pos: [0, 0, 1], uv: [0, 0] },
    { pos: [1, 0, 0], uv: [1, 1] }, { pos: [0, 0, 0], uv: [0, 1] } ] },
  { dir: [0, 1, 0], shade: SHADE_TOP, corners: [
    { pos: [0, 1, 1], uv: [1, 1] }, { pos: [1, 1, 1], uv: [0, 1] },
    { pos: [0, 1, 0], uv: [1, 0] }, { pos: [1, 1, 0], uv: [0, 0] } ] },
  { dir: [0, 0, -1], shade: SHADE_Z, corners: [
    { pos: [1, 0, 0], uv: [0, 0] }, { pos: [0, 0, 0], uv: [1, 0] },
    { pos: [1, 1, 0], uv: [0, 1] }, { pos: [0, 1, 0], uv: [1, 1] } ] },
  { dir: [0, 0, 1], shade: SHADE_Z, corners: [
    { pos: [0, 0, 1], uv: [0, 0] }, { pos: [1, 0, 1], uv: [1, 0] },
    { pos: [0, 1, 1], uv: [0, 1] }, { pos: [1, 1, 1], uv: [1, 1] } ] },
]

const WATER_TOP = 14 / 16

class Emitter {
  positions: number[] = []
  uvs: number[] = []
  colors: number[] = []
  indices: number[] = []
  vertCount = 0

  quad(
    px: readonly number[], py: readonly number[], pz: readonly number[],
    us: readonly number[], vs: readonly number[],
    r: readonly number[], g: readonly number[], b: readonly number[],
    flip: boolean,
  ): void {
    const base = this.vertCount
    for (let i = 0; i < 4; i++) {
      this.positions.push(px[i], py[i], pz[i])
      this.uvs.push(us[i], vs[i])
      this.colors.push(
        Math.round(Math.min(1, r[i]) * 255),
        Math.round(Math.min(1, g[i]) * 255),
        Math.round(Math.min(1, b[i]) * 255),
      )
    }
    if (flip) this.indices.push(base, base + 1, base + 3, base, base + 3, base + 2)
    else this.indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3)
    this.vertCount += 4
  }

  build(): MeshBuffers {
    return {
      positions: new Float32Array(this.positions),
      uvs: new Float32Array(this.uvs),
      colors: new Uint8Array(this.colors),
      indices: new Uint32Array(this.indices),
    }
  }
}

/** 면 생성 매트릭스 (§2.5) — cur 블록의, nb 를 향한 면을 생성하는가 */
export function shouldRenderFace(cur: number, nb: number): boolean {
  if (isOpaque(nb)) return false // UNLOADED 포함 (프론티어는 메시 안 함)
  const curDef = blockDef(cur)
  switch (curDef.renderClass) {
    case 'opaque':
      return true
    case 'cutout':
      if (cur === Block.Glass) return nb !== Block.Glass // 동일 id 컬
      return true // 잎: 잎-잎 면 유지
    case 'water':
      return nb !== Block.Water && nb !== Block.Glass
    default:
      return false
  }
}

function tileUv(tile: number, uvx: number, uvy: number): [number, number] {
  const col = tile & 15
  const row = tile >> 4
  // 반 텍셀 인셋 — 아틀라스 이웃 타일 블리딩 방지
  return [(col * 16 + 0.5 + uvx * 15) / 256, (row * 16 + 0.5 + uvy * 15) / 256]
}

/**
 * 청크 메싱. padded = 18×128×18 (§2.8), biomes = 중심 청크 16×16 기둥별 바이옴.
 */
export function meshChunk(padded: Uint8Array, biomes: Uint8Array): ChunkMeshData {
  const opaque = new Emitter()
  const cutout = new Emitter()
  const water = new Emitter()
  let yMin = CHUNK_Y
  let yMax = 0

  const at = (x: number, y: number, z: number): number => {
    if (y < 0) return Block.Bedrock // 월드 바닥 아래 — 하면 렌더 안 함
    if (y >= CHUNK_Y) return Block.Air
    return padded[(y * PAD_Z + z) * PAD_X + x]
  }

  for (let z = 0; z < CHUNK_Z; z++) {
    for (let x = 0; x < CHUNK_X; x++) {
      const biome = biomes[z * CHUNK_X + x]
      const tint = BIOME_TINTS[biome] ?? BIOME_TINTS[0]
      const px1 = x + 1 // 패딩 좌표
      const pz1 = z + 1
      for (let y = 0; y < CHUNK_Y; y++) {
        const id = padded[(y * PAD_Z + pz1) * PAD_X + px1]
        if (id === Block.Air) continue
        const def = blockDef(id)

        if (def.renderClass === 'cross') {
          emitCross(cutout, x, y, z, id, def.tint === 'all' ? tint : null)
          if (y < yMin) yMin = y
          if (y + 1 > yMax) yMax = y + 1
          continue
        }

        const isWater = def.renderClass === 'water'
        const surfaceWater = isWater && at(px1, y + 1, pz1) !== Block.Water
        const cellTop = surfaceWater ? WATER_TOP : 1

        for (const face of FACES) {
          const [dx, dy, dz] = face.dir
          const nb = at(px1 + dx, y + dy, pz1 + dz)
          if (!shouldRenderFace(id, nb)) continue
          // 물 상면은 위가 물이 아닐 때만 (§2.5 매트릭스) — shouldRenderFace 로 이미 처리됨
          const tileName = dy === 1 ? def.tiles.top : dy === -1 ? def.tiles.bottom : def.tiles.side
          const tile = TILE_INDEX[tileName]
          const tinted = def.tint === 'all' || (def.tint === 'top' && dy === 1)
          const tr = tinted ? tint[0] : 1
          const tg = tinted ? tint[1] : 1
          const tb = tinted ? tint[2] : 1
          const useAo = def.renderClass === 'opaque' || id === Block.Leaves

          const pxArr: number[] = [], pyArr: number[] = [], pzArr: number[] = []
          const usArr: number[] = [], vsArr: number[] = []
          const rArr: number[] = [], gArr: number[] = [], bArr: number[] = []
          const aoArr: number[] = []

          for (const corner of face.corners) {
            const [cx, cy, cz] = corner.pos
            pxArr.push(x + cx)
            pyArr.push(y + (cy === 1 ? cellTop : 0))
            pzArr.push(z + cz)
            const [u, v] = tileUv(tile, corner.uv[0], corner.uv[1])
            usArr.push(u)
            vsArr.push(v)
            let ao = 3
            if (useAo) ao = vertexAo(at, px1, y, pz1, face.dir, corner.pos)
            aoArr.push(ao)
            const light = face.shade * AO_COEF[ao]
            rArr.push(light * tr)
            gArr.push(light * tg)
            bArr.push(light * tb)
          }
          // 쿼드 대각선 플립 (§2.5): 기본 분할 대각선 = v1–v2
          const flip = aoArr[1] + aoArr[2] > aoArr[0] + aoArr[3]
          const bucket = isWater ? water : def.renderClass === 'cutout' ? cutout : opaque
          bucket.quad(pxArr, pyArr, pzArr, usArr, vsArr, rArr, gArr, bArr, flip)
          if (y < yMin) yMin = y
          if (y + 1 > yMax) yMax = y + 1
        }
      }
    }
  }

  if (yMin > yMax) { yMin = 0; yMax = 0 }
  return { opaque: opaque.build(), cutout: cutout.build(), water: water.build(), yMin, yMax }
}

/** 정점 AO — side1/side2/corner 3샘플, 차폐자 = 불투명만 (§2.5) */
function vertexAo(
  at: (x: number, y: number, z: number) => number,
  px: number, y: number, pz: number,
  dir: readonly [number, number, number],
  cornerPos: readonly [number, number, number],
): number {
  const [dx, dy, dz] = dir
  // 법선 축과 접선 축 결정
  let s1x = 0, s1y = 0, s1z = 0, s2x = 0, s2y = 0, s2z = 0
  if (dx !== 0) {
    s1y = cornerPos[1] === 1 ? 1 : -1
    s2z = cornerPos[2] === 1 ? 1 : -1
  } else if (dy !== 0) {
    s1x = cornerPos[0] === 1 ? 1 : -1
    s2z = cornerPos[2] === 1 ? 1 : -1
  } else {
    s1x = cornerPos[0] === 1 ? 1 : -1
    s2y = cornerPos[1] === 1 ? 1 : -1
  }
  const nx = px + dx, ny = y + dy, nz = pz + dz
  const side1 = isOpaque(at(nx + s1x, ny + s1y, nz + s1z)) ? 1 : 0
  const side2 = isOpaque(at(nx + s2x, ny + s2y, nz + s2z)) ? 1 : 0
  if (side1 && side2) return 0
  const corner = isOpaque(at(nx + s1x + s2x, ny + s1y + s2y, nz + s1z + s2z)) ? 1 : 0
  return 3 - (side1 + side2 + corner)
}

/** 십자형 식물 — 대각 쿼드 2장 (컷아웃 버킷, DoubleSide 재질 전제) */
function emitCross(em: Emitter, x: number, y: number, z: number, id: number, tint: readonly [number, number, number] | null): void {
  const def = blockDef(id)
  const tile = TILE_INDEX[def.tiles.side]
  const r = tint ? tint[0] : 1, g = tint ? tint[1] : 1, b = tint ? tint[2] : 1
  const light = 0.9 // 십자 식물은 AO 없이 고정 밝기
  const rr = [light * r, light * r, light * r, light * r]
  const gg = [light * g, light * g, light * g, light * g]
  const bb = [light * b, light * b, light * b, light * b]
  const in0 = 0.146, in1 = 1 - 0.146
  const [u0, v0] = tileUv(tile, 0, 0)
  const [u1, v1] = tileUv(tile, 1, 1)
  // 대각선 1: (in0,in0) → (in1,in1)
  em.quad(
    [x + in0, x + in1, x + in0, x + in1],
    [y, y, y + 1, y + 1],
    [z + in0, z + in1, z + in0, z + in1],
    [u0, u1, u0, u1], [v0, v0, v1, v1],
    rr, gg, bb, false,
  )
  // 대각선 2: (in1,in0) → (in0,in1)
  em.quad(
    [x + in1, x + in0, x + in1, x + in0],
    [y, y, y + 1, y + 1],
    [z + in0, z + in1, z + in0, z + in1],
    [u0, u1, u0, u1], [v0, v0, v1, v1],
    rr, gg, bb, false,
  )
}
