// 타일 이름 → 아틀라스 인덱스 (16×16 그리드, 타일 16px). 순서가 곧 인덱스 — 변경 시 아틀라스 골든 갱신 필요.

export const TILE_NAMES = [
  'grass_top', 'grass_side', 'dirt', 'stone', 'cobble',
  'sand', 'sandstone', 'sandstone_top', 'snow', 'snow_side',
  'log_side', 'log_top', 'leaves', 'planks', 'glass',
  'brick', 'coal_ore', 'iron_ore', 'gold_ore', 'diamond_ore',
  'bedrock', 'water', 'cactus_side', 'cactus_top', 'flower',
  'tall_grass', 'sun', 'moon',
] as const

export type TileName = (typeof TILE_NAMES)[number]

export const TILE_INDEX: Readonly<Record<string, number>> = Object.fromEntries(
  TILE_NAMES.map((n, i) => [n, i]),
)

export const ATLAS_SIZE = 256
export const TILE_SIZE = 16
