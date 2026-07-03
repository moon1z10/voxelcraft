// 결정적 PRNG·해시 — 사칙연산·비트 연산만 사용 (PLAN.md §2.7 크로스 엔진 결정성)

/** 문자열 → 32비트 시드 (xmur3) */
export function hashString(str: string): number {
  let h = 1779033703 ^ str.length
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507)
  h = Math.imul(h ^ (h >>> 13), 3266489909)
  return (h ^= h >>> 16) >>> 0
}

/** mulberry32 — [0,1) float 스트림 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** (시드, 정수 좌표들) → 32비트 해시. 청크별·기능별 서브시드 도출용 */
export function hashCoords(seed: number, ...coords: number[]): number {
  let h = seed >>> 0
  for (const c of coords) {
    h = Math.imul(h ^ (c | 0), 2654435761)
    h = (h << 13) | (h >>> 19)
    h = Math.imul(h, 2246822519)
  }
  h ^= h >>> 16
  h = Math.imul(h, 2654435761)
  h ^= h >>> 15
  return h >>> 0
}
