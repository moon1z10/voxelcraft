// 절차적 픽셀 텍스처 아틀라스 (PLAN.md §2.6)
// Canvas2D 미사용 — 순수 함수가 Uint8ClampedArray 에 직접 픽셀을 쓴다 (Node 테스트 가능·픽셀 결정성).

import { hashString, mulberry32 } from '../core/rng'
import { ATLAS_SIZE, TILE_INDEX, TILE_NAMES, TILE_SIZE } from './tiles'

export interface Atlas {
  width: number
  height: number
  data: Uint8ClampedArray // RGBA
}

type Rng = () => number
type Paint = (x: number, y: number, r: number, g: number, b: number, a?: number) => void

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v)
}

/** 시드 결정적 아틀라스 생성 */
export function buildAtlas(seed = hashString('voxelcraft-atlas-v1')): Atlas {
  const data = new Uint8ClampedArray(ATLAS_SIZE * ATLAS_SIZE * 4)

  for (const name of TILE_NAMES) {
    const idx = TILE_INDEX[name]
    const col = idx % (ATLAS_SIZE / TILE_SIZE)
    const row = Math.floor(idx / (ATLAS_SIZE / TILE_SIZE))
    const rng = mulberry32((seed ^ (idx * 2654435761)) >>> 0)
    // paint(x,y): y=0 이 시각적 '위' — GL v=0 은 데이터 하단이므로 행을 뒤집어 기록
    const paint: Paint = (x, y, r, g, b, a = 255) => {
      const dr = row * TILE_SIZE + (TILE_SIZE - 1 - y)
      const dc = col * TILE_SIZE + x
      const o = (dr * ATLAS_SIZE + dc) * 4
      data[o] = clamp255(r); data[o + 1] = clamp255(g); data[o + 2] = clamp255(b); data[o + 3] = clamp255(a)
    }
    TILE_GEN[name](paint, rng)
  }
  return { width: ATLAS_SIZE, height: ATLAS_SIZE, data }
}

/** 단일 타일의 RGBA 픽셀 추출 (UI 아이콘용) — y=0 = 시각적 위 */
export function extractTile(atlas: Atlas, tile: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(TILE_SIZE * TILE_SIZE * 4)
  const col = tile % (ATLAS_SIZE / TILE_SIZE)
  const row = Math.floor(tile / (ATLAS_SIZE / TILE_SIZE))
  for (let y = 0; y < TILE_SIZE; y++) {
    for (let x = 0; x < TILE_SIZE; x++) {
      const dr = row * TILE_SIZE + (TILE_SIZE - 1 - y)
      const src = (dr * ATLAS_SIZE + col * TILE_SIZE + x) * 4
      const dst = (y * TILE_SIZE + x) * 4
      out[dst] = atlas.data[src]; out[dst + 1] = atlas.data[src + 1]
      out[dst + 2] = atlas.data[src + 2]; out[dst + 3] = atlas.data[src + 3]
    }
  }
  return out
}

// ---- 타일 생성기 ----

function noisy(paint: Paint, rng: Rng, r: number, g: number, b: number, v: number, a = 255): void {
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const f = 1 + (rng() * 2 - 1) * v
      paint(x, y, r * f, g * f, b * f, a)
    }
  }
}

function speckle(paint: Paint, rng: Rng, count: number, r: number, g: number, b: number): void {
  for (let i = 0; i < count; i++) {
    const x = Math.floor(rng() * 16)
    const y = Math.floor(rng() * 16)
    paint(x, y, r, g, b)
    if (rng() < 0.6) paint(Math.min(15, x + 1), y, r * 1.15, g * 1.15, b * 1.15)
    if (rng() < 0.4) paint(x, Math.min(15, y + 1), r * 0.9, g * 0.9, b * 0.9)
  }
}

function oreBlobs(paint: Paint, rng: Rng, r: number, g: number, b: number): void {
  for (let i = 0; i < 4; i++) {
    const cx = 2 + Math.floor(rng() * 12)
    const cy = 2 + Math.floor(rng() * 12)
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (Math.abs(dx) + Math.abs(dy) === 2 && rng() < 0.6) continue
        const f = 1 + (rng() * 2 - 1) * 0.12
        paint(
          Math.max(0, Math.min(15, cx + dx)),
          Math.max(0, Math.min(15, cy + dy)),
          r * f, g * f, b * f,
        )
      }
    }
  }
}

const TILE_GEN: Record<string, (paint: Paint, rng: Rng) => void> = {
  grass_top(p, rng) { noisy(p, rng, 158, 158, 158, 0.14) }, // 그레이스케일 — 정점색 틴트
  grass_side(p, rng) {
    noisy(p, rng, 134, 96, 67, 0.12)
    for (let x = 0; x < 16; x++) {
      const depth = 2 + Math.floor(rng() * 3)
      for (let y = 0; y < depth; y++) {
        const f = 1 + (rng() * 2 - 1) * 0.12
        p(x, y, 88 * f, 148 * f, 58 * f)
      }
    }
  },
  dirt(p, rng) { noisy(p, rng, 134, 96, 67, 0.13); speckle(p, rng, 8, 100, 70, 48) },
  stone(p, rng) { noisy(p, rng, 127, 127, 127, 0.07); speckle(p, rng, 10, 104, 104, 104) },
  cobble(p, rng) {
    noisy(p, rng, 118, 118, 118, 0.06)
    // 자갈 셀 경계 — 4×4 그리드에 지터
    for (let gy = 0; gy < 4; gy++) {
      for (let gx = 0; gx < 4; gx++) {
        const bx = gx * 4 + Math.floor(rng() * 2)
        const by = gy * 4 + Math.floor(rng() * 2)
        for (let i = 0; i < 4; i++) {
          p(Math.min(15, bx + i), Math.min(15, by), 86, 86, 86)
          p(Math.min(15, bx), Math.min(15, by + i), 90, 90, 90)
        }
        p(Math.min(15, bx + 1), Math.min(15, by + 1), 150, 150, 150)
      }
    }
  },
  sand(p, rng) { noisy(p, rng, 219, 207, 160, 0.07) },
  sandstone(p, rng) {
    noisy(p, rng, 213, 199, 150, 0.05)
    for (const y of [4, 9, 13]) {
      for (let x = 0; x < 16; x++) if (rng() < 0.8) p(x, y, 186, 170, 122)
    }
  },
  sandstone_top(p, rng) { noisy(p, rng, 216, 203, 155, 0.04) },
  snow(p, rng) { noisy(p, rng, 242, 246, 251, 0.03) },
  snow_side(p, rng) {
    noisy(p, rng, 134, 96, 67, 0.12)
    for (let x = 0; x < 16; x++) {
      const depth = 4 + Math.floor(rng() * 2)
      for (let y = 0; y < depth; y++) p(x, y, 240, 244, 250)
    }
  },
  log_side(p, rng) {
    for (let x = 0; x < 16; x++) {
      const stripe = (x % 4) < 2 ? 1 : 0.78
      for (let y = 0; y < 16; y++) {
        const f = (1 + (rng() * 2 - 1) * 0.1) * stripe
        p(x, y, 96 * f, 68 * f, 40 * f)
      }
    }
  },
  log_top(p, rng) {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const dx = x - 7.5, dy = y - 7.5
        const d = Math.sqrt(dx * dx + dy * dy)
        const ring = Math.floor(d) % 2 === 0 ? 1 : 0.8
        const f = ring * (1 + (rng() * 2 - 1) * 0.06)
        p(x, y, 172 * f, 136 * f, 86 * f)
      }
    }
  },
  leaves(p, rng) {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        if (rng() < 0.12) { p(x, y, 0, 0, 0, 0); continue }
        const f = 1 + (rng() * 2 - 1) * 0.22
        const l = 150 * f
        p(x, y, l, l, l) // 그레이스케일 — 틴트
      }
    }
  },
  planks(p, rng) {
    for (let y = 0; y < 16; y++) {
      const seam = y % 4 === 3
      for (let x = 0; x < 16; x++) {
        const f = 1 + (rng() * 2 - 1) * 0.08
        if (seam) p(x, y, 110 * f, 84 * f, 50 * f)
        else p(x, y, 172 * f, 136 * f, 84 * f)
      }
    }
  },
  glass(p, rng) {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const border = x === 0 || x === 15 || y === 0 || y === 15
        if (border) p(x, y, 205, 225, 232)
        else p(x, y, 0, 0, 0, 0)
      }
    }
    // 대각 광택 줄
    for (let i = 3; i < 9; i++) p(i, 12 - i + 2, 225, 240, 245, 160)
    void rng
  },
  brick(p, rng) {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const row = Math.floor(y / 4)
        const offset = row % 2 === 0 ? 0 : 4
        const mortarY = y % 4 === 3
        const mortarX = (x + offset) % 8 === 7
        const f = 1 + (rng() * 2 - 1) * 0.07
        if (mortarY || mortarX) p(x, y, 188 * f, 178 * f, 172 * f)
        else p(x, y, 154 * f, 88 * f, 72 * f)
      }
    }
  },
  coal_ore(p, rng) { TILE_GEN.stone(p, rng); oreBlobs(p, rng, 42, 42, 46) },
  iron_ore(p, rng) { TILE_GEN.stone(p, rng); oreBlobs(p, rng, 216, 172, 140) },
  gold_ore(p, rng) { TILE_GEN.stone(p, rng); oreBlobs(p, rng, 250, 210, 78) },
  diamond_ore(p, rng) { TILE_GEN.stone(p, rng); oreBlobs(p, rng, 108, 230, 222) },
  bedrock(p, rng) { noisy(p, rng, 62, 62, 62, 0.3) },
  water(p, rng) { noisy(p, rng, 50, 94, 178, 0.06, 190) },
  cactus_side(p, rng) {
    noisy(p, rng, 58, 122, 48, 0.08)
    for (const x of [1, 5, 9, 13]) {
      for (let y = 0; y < 16; y++) p(x, y, 44, 94, 38)
    }
    for (let i = 0; i < 6; i++) p(Math.floor(rng() * 16), Math.floor(rng() * 16), 210, 220, 190)
  },
  cactus_top(p, rng) {
    noisy(p, rng, 70, 134, 56, 0.06)
    for (let i = 0; i < 16; i++) { p(i, 0, 50, 100, 42); p(i, 15, 50, 100, 42); p(0, i, 50, 100, 42); p(15, i, 50, 100, 42) }
  },
  flower(p, rng) {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) p(x, y, 0, 0, 0, 0)
    for (let y = 7; y < 16; y++) p(8, y, 62, 120, 48) // 줄기
    p(7, 10, 70, 130, 52); p(9, 12, 70, 130, 52) // 잎
    for (let y = 3; y <= 7; y++) {
      for (let x = 6; x <= 10; x++) {
        const dx = x - 8, dy = y - 5
        if (dx * dx + dy * dy <= 5) p(x, y, 208, 52, 44)
      }
    }
    p(8, 5, 244, 208, 60) // 꽃술
    void rng
  },
  tall_grass(p, rng) {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) p(x, y, 0, 0, 0, 0)
    for (let i = 0; i < 9; i++) {
      const x = 1 + Math.floor(rng() * 14)
      const h = 6 + Math.floor(rng() * 9)
      const lean = rng() < 0.5 ? -1 : 1
      for (let y = 0; y < h; y++) {
        const xx = Math.max(0, Math.min(15, x + (y > h - 4 ? lean : 0)))
        const l = 140 + rng() * 60
        p(xx, 15 - y, l, l, l) // 그레이스케일 — 틴트
      }
    }
  },
  sun(p, rng) {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const dx = x - 7.5, dy = y - 7.5
        const d = Math.sqrt(dx * dx + dy * dy)
        if (d <= 6) p(x, y, 255, 240, 170)
        else if (d <= 7) p(x, y, 255, 220, 120, 140)
        else p(x, y, 0, 0, 0, 0)
      }
    }
    void rng
  },
  moon(p, rng) {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const dx = x - 7.5, dy = y - 7.5
        const d = Math.sqrt(dx * dx + dy * dy)
        if (d <= 5.5) {
          const f = 1 + (rng() * 2 - 1) * 0.08
          p(x, y, 226 * f, 230 * f, 240 * f)
        } else p(x, y, 0, 0, 0, 0)
      }
    }
  },
}
