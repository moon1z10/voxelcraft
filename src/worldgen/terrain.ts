// 지형 생성 파이프라인 (PLAN.md §2.7) — 청크당 순수 함수, 워커에서 실행
// 제약: 초월함수 금지 (사칙연산·sqrt·floor·정수/비트만)

import { BEDROCK_Y, CHUNK_VOLUME, CHUNK_X, CHUNK_Y, CHUNK_Z, SEA_LEVEL } from '../core/config'
import { hashCoords, mulberry32 } from '../core/rng'
import { Block } from '../voxel/blocks'
import { voxelIndex } from '../voxel/chunk'
import { fbm2, Simplex } from './noise'

export const enum Biome {
  Plains = 0,
  Desert = 1,
  Snowy = 2,
}

/** 시드에서 파생된 노이즈 세트 — 워커/메인 공용 */
export class Generator {
  readonly seed: number
  private readonly heightN: Simplex
  private readonly mountainN: Simplex
  private readonly tempN: Simplex
  private readonly moistN: Simplex
  private readonly cave1: Simplex
  private readonly cave2: Simplex

  constructor(seed: number) {
    this.seed = seed >>> 0
    this.heightN = new Simplex(hashCoords(seed, 1))
    this.mountainN = new Simplex(hashCoords(seed, 2))
    this.tempN = new Simplex(hashCoords(seed, 3))
    this.moistN = new Simplex(hashCoords(seed, 4))
    this.cave1 = new Simplex(hashCoords(seed, 5))
    this.cave2 = new Simplex(hashCoords(seed, 6))
  }

  biomeAt(wx: number, wz: number): Biome {
    const t = fbm2(this.tempN, wx * 0.0016, wz * 0.0016, 3)
    const m = fbm2(this.moistN, wx * 0.002, wz * 0.002, 3)
    if (t < -0.28) return Biome.Snowy
    if (t > 0.24 && m < 0.05) return Biome.Desert
    return Biome.Plains
  }

  /** 지형 표면 높이 (나무 제외). 스폰 탐색·기둥 채우기 공용 */
  heightAt(wx: number, wz: number): number {
    const base = 40 + ((fbm2(this.heightN, wx * 0.007, wz * 0.007, 5) + 1) / 2) * 28 // 40..68
    let m = fbm2(this.mountainN, wx * 0.0035, wz * 0.0035, 4)
    m = m > 0 ? m : 0
    const mountains = m * m * 60
    // 설산 바이옴은 산 진폭 가중 (연속성: temp 노이즈로 스무스 가중)
    const t = fbm2(this.tempN, wx * 0.0016, wz * 0.0016, 3)
    const snowW = t < -0.28 ? 1 : t < -0.08 ? (-0.08 - t) / 0.2 : 0
    const h = base + mountains * (1 + 0.6 * snowW)
    const hi = Math.floor(h)
    return hi < 1 ? 1 : hi > 120 ? 120 : hi
  }

  private carveCave(wx: number, y: number, wz: number): boolean {
    const n1 = this.cave1.noise3(wx * 0.015, y * 0.028, wz * 0.015)
    if (n1 > 0.085 || n1 < -0.085) return false
    const n2 = this.cave2.noise3(wx * 0.017, y * 0.024, wz * 0.017)
    return n2 < 0.085 && n2 > -0.085
  }

  /** 청크 전체 생성 → {voxels, biomes} */
  generateChunk(cx: number, cz: number): { voxels: Uint8Array; biomes: Uint8Array } {
    const voxels = new Uint8Array(CHUNK_VOLUME)
    const biomes = new Uint8Array(CHUNK_X * CHUNK_Z)
    const heights = new Int32Array(CHUNK_X * CHUNK_Z)

    for (let z = 0; z < CHUNK_Z; z++) {
      for (let x = 0; x < CHUNK_X; x++) {
        const wx = cx * CHUNK_X + x
        const wz = cz * CHUNK_Z + z
        const biome = this.biomeAt(wx, wz)
        const h = this.heightAt(wx, wz)
        biomes[z * CHUNK_X + x] = biome
        heights[z * CHUNK_X + x] = h

        voxels[voxelIndex(x, BEDROCK_Y, z)] = Block.Bedrock
        for (let y = 1; y <= h; y++) {
          voxels[voxelIndex(x, y, z)] = Block.Stone
        }
        // 지표 레이어
        if (h >= 1) {
          if (biome === Biome.Desert) {
            for (let y = h; y > h - 3 && y > 0; y--) voxels[voxelIndex(x, y, z)] = Block.Sand
            for (let y = h - 3; y > h - 5 && y > 0; y--) voxels[voxelIndex(x, y, z)] = Block.Sandstone
          } else if (h < SEA_LEVEL) {
            // 해저면: 해안 근처 모래, 깊은 곳 흙
            const floorBlock = h >= SEA_LEVEL - 5 ? Block.Sand : Block.Dirt
            for (let y = h; y > h - 3 && y > 0; y--) voxels[voxelIndex(x, y, z)] = floorBlock
          } else {
            voxels[voxelIndex(x, h, z)] = biome === Biome.Snowy ? Block.SnowGrass : Block.Grass
            for (let y = h - 1; y > h - 4 && y > 0; y--) voxels[voxelIndex(x, y, z)] = Block.Dirt
          }
        }
        // 물 (§2.7 #4)
        if (h < SEA_LEVEL) {
          for (let y = h + 1; y <= SEA_LEVEL; y++) voxels[voxelIndex(x, y, z)] = Block.Water
        }
        // 동굴 (§2.7 #5) — 해저면 상부 6블록 보호
        const caveTop = h < SEA_LEVEL ? h - 6 : h - 1
        const yMax = caveTop < 100 ? caveTop : 100
        for (let y = 8; y <= yMax; y++) {
          if (this.carveCave(wx, y, wz)) voxels[voxelIndex(x, y, z)] = Block.Air
        }
      }
    }

    this.placeOres(voxels, cx, cz)
    this.placeDecorations(voxels, biomes, heights, cx, cz)
    return { voxels, biomes }
  }

  private placeOres(voxels: Uint8Array, cx: number, cz: number): void {
    const ORES: Array<[number, number, number, number]> = [
      // [블록, 시도 횟수, 최소 y, 최대 y]
      [Block.CoalOre, 8, 20, 80],
      [Block.IronOre, 6, 10, 56],
      [Block.GoldOre, 3, 4, 28],
      [Block.DiamondOre, 2, 2, 14],
    ]
    for (const [ore, attempts, yMin, yMax] of ORES) {
      const rng = mulberry32(hashCoords(this.seed, cx, cz, 100 + ore))
      for (let a = 0; a < attempts; a++) {
        let x = Math.floor(rng() * CHUNK_X)
        let z = Math.floor(rng() * CHUNK_Z)
        let y = yMin + Math.floor(rng() * (yMax - yMin + 1))
        const len = 4 + Math.floor(rng() * 6)
        for (let i = 0; i < len; i++) {
          if (x >= 0 && x < CHUNK_X && z >= 0 && z < CHUNK_Z && y >= 1 && y < CHUNK_Y) {
            const idx = voxelIndex(x, y, z)
            if (voxels[idx] === Block.Stone) voxels[idx] = ore
          }
          const dir = Math.floor(rng() * 6)
          if (dir === 0) x++
          else if (dir === 1) x--
          else if (dir === 2) y++
          else if (dir === 3) y--
          else if (dir === 4) z++
          else z--
        }
      }
    }
  }

  private placeDecorations(
    voxels: Uint8Array, biomes: Uint8Array, heights: Int32Array, cx: number, cz: number,
  ): void {
    const rng = mulberry32(hashCoords(this.seed, cx, cz, 999))
    const surfaceAt = (x: number, z: number) => heights[z * CHUNK_X + x]
    const biomeAtL = (x: number, z: number) => biomes[z * CHUNK_X + x]

    // 나무 — 몸통은 [2..13] 한정 (캐노피가 청크를 넘지 않게, §2.7 #7)
    const treeAttempts = 3
    for (let a = 0; a < treeAttempts; a++) {
      if (rng() > 0.55) continue
      const x = 2 + Math.floor(rng() * 12)
      const z = 2 + Math.floor(rng() * 12)
      const h = surfaceAt(x, z)
      const biome = biomeAtL(x, z)
      const surface = voxels[voxelIndex(x, h, z)]
      if (h < SEA_LEVEL || h + 9 >= CHUNK_Y) continue
      if (biome === Biome.Plains && surface === Block.Grass) {
        this.oakTree(voxels, x, h, z, rng)
      } else if (biome === Biome.Snowy && surface === Block.SnowGrass && rng() < 0.7) {
        this.spruceTree(voxels, x, h, z, rng)
      }
    }
    // 선인장 (사막)
    for (let a = 0; a < 3; a++) {
      if (rng() > 0.4) continue
      const x = Math.floor(rng() * CHUNK_X)
      const z = Math.floor(rng() * CHUNK_Z)
      const h = surfaceAt(x, z)
      if (biomeAtL(x, z) !== Biome.Desert || h < SEA_LEVEL) continue
      if (voxels[voxelIndex(x, h, z)] !== Block.Sand) continue
      const height = 1 + Math.floor(rng() * 3)
      for (let i = 1; i <= height && h + i < CHUNK_Y; i++) {
        const idx = voxelIndex(x, h + i, z)
        if (voxels[idx] === Block.Air) voxels[idx] = Block.Cactus
      }
    }
    // 꽃·억새 (평원)
    for (let a = 0; a < 10; a++) {
      if (rng() > 0.6) continue
      const x = Math.floor(rng() * CHUNK_X)
      const z = Math.floor(rng() * CHUNK_Z)
      const h = surfaceAt(x, z)
      if (biomeAtL(x, z) !== Biome.Plains || h < SEA_LEVEL || h + 1 >= CHUNK_Y) continue
      if (voxels[voxelIndex(x, h, z)] !== Block.Grass) continue
      const idx = voxelIndex(x, h + 1, z)
      if (voxels[idx] === Block.Air) {
        voxels[idx] = rng() < 0.25 ? Block.Flower : Block.TallGrass
      }
    }
  }

  private oakTree(voxels: Uint8Array, x: number, h: number, z: number, rng: () => number): void {
    const trunkH = 4 + Math.floor(rng() * 3)
    const top = h + trunkH
    // 잎 블롭: 몸통 상단 주변 2층 반경 2, 위 1층 반경 1, 꼭대기 십자
    for (let ly = top - 2; ly <= top - 1; ly++) {
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          if (Math.abs(dx) === 2 && Math.abs(dz) === 2 && rng() < 0.5) continue
          const idx = voxelIndex(x + dx, ly, z + dz)
          if (voxels[idx] === Block.Air) voxels[idx] = Block.Leaves
        }
      }
    }
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const idx = voxelIndex(x + dx, top, z + dz)
        if (voxels[idx] === Block.Air) voxels[idx] = Block.Leaves
      }
    }
    const topIdx = voxelIndex(x, top + 1, z)
    if (voxels[topIdx] === Block.Air) voxels[topIdx] = Block.Leaves
    for (let y = h + 1; y < top; y++) voxels[voxelIndex(x, y, z)] = Block.Log
  }

  private spruceTree(voxels: Uint8Array, x: number, h: number, z: number, rng: () => number): void {
    const trunkH = 5 + Math.floor(rng() * 3)
    const top = h + trunkH
    for (let ly = h + 2; ly <= top; ly++) {
      const fromTop = top - ly
      const r = fromTop === 0 ? 0 : fromTop % 2 === 1 ? 1 : 2
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.abs(dx) === r && Math.abs(dz) === r && r === 2) continue
          const idx = voxelIndex(x + dx, ly, z + dz)
          if (voxels[idx] === Block.Air) voxels[idx] = Block.Leaves
        }
      }
    }
    const topIdx = voxelIndex(x, top + 1, z)
    if (voxels[topIdx] === Block.Air) voxels[topIdx] = Block.Leaves
    for (let y = h + 1; y < top; y++) voxels[voxelIndex(x, y, z)] = Block.Log
  }
}

/** 스폰 나선 탐색 (PLAN.md §1.7) — 지표 ≥ 해수면인 첫 기둥 */
export function findSpawn(gen: Generator): { x: number; y: number; z: number } {
  let best = { x: 0.5, y: 80, z: 0.5, h: -1 }
  // 정사각 나선: 반경 0..64 블록, 4블록 간격 샘플
  for (let r = 0; r <= 64; r += 4) {
    for (let dx = -r; dx <= r; dx += 4) {
      for (let dz = -r; dz <= r; dz += 4) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue
        const h = gen.heightAt(dx, dz)
        if (h >= SEA_LEVEL) {
          return { x: dx + 0.5, y: h + 1, z: dz + 0.5 }
        }
        if (h > best.h) best = { x: dx + 0.5, y: h + 1, z: dz + 0.5, h }
      }
    }
  }
  return { x: best.x, y: best.y, z: best.z } // 폴백: 최고 후보 (바다 위라도)
}
