// 블록 카탈로그 + 레지스트리 (PLAN.md §1.3, §1.6)

export const enum Block {
  Air = 0,
  Grass = 1,
  Dirt = 2,
  Stone = 3,
  Cobble = 4,
  Sand = 5,
  Sandstone = 6,
  SnowGrass = 7,
  Log = 8,
  Leaves = 9,
  Planks = 10,
  Glass = 11,
  Brick = 12,
  CoalOre = 13,
  IronOre = 14,
  GoldOre = 15,
  DiamondOre = 16,
  Bedrock = 17,
  Water = 18,
  Cactus = 19,
  Flower = 20,
  TallGrass = 21,
}

/** 미로드 청크 센티널 (§1.6) — 실블록 id로는 사용 금지 */
export const UNLOADED = 255

export type RenderClass = 'air' | 'opaque' | 'cutout' | 'cross' | 'water'
/** 정점색 틴트: 'top' = 상면만, 'all' = 전 면, null = 없음 */
export type TintMode = 'top' | 'all' | null

export interface BlockDef {
  id: number
  name: string
  korName: string
  renderClass: RenderClass
  /** 물리 충돌 대상 */
  solid: boolean
  /** 면 컬링·AO 차폐자 여부 */
  opaque: boolean
  /** 설치 시 치환 가능 (물·식물) */
  replaceable: boolean
  breakable: boolean
  /** 인벤토리 팔레트 노출 */
  placeable: boolean
  tint: TintMode
  /** 십자 식물의 지지 블록 요구 (아래가 이 목록에 있어야 설치 가능) */
  supportOn: readonly number[] | null
  /** 타일 이름 {top, side, bottom} — textures/atlas.ts 의 TILE 인덱스와 연결 */
  tiles: { top: string; side: string; bottom: string }
}

function def(d: BlockDef): BlockDef {
  return d
}
const t = (top: string, side = top, bottom = side) => ({ top, side, bottom })

const SOIL = [Block.Grass, Block.Dirt, Block.SnowGrass] as const

export const BLOCKS: readonly BlockDef[] = [
  def({ id: Block.Air, name: 'air', korName: '공기', renderClass: 'air', solid: false, opaque: false, replaceable: true, breakable: false, placeable: false, tint: null, supportOn: null, tiles: t('') }),
  def({ id: Block.Grass, name: 'grass', korName: '잔디', renderClass: 'opaque', solid: true, opaque: true, replaceable: false, breakable: true, placeable: true, tint: 'top', supportOn: null, tiles: { top: 'grass_top', side: 'grass_side', bottom: 'dirt' } }),
  def({ id: Block.Dirt, name: 'dirt', korName: '흙', renderClass: 'opaque', solid: true, opaque: true, replaceable: false, breakable: true, placeable: true, tint: null, supportOn: null, tiles: t('dirt') }),
  def({ id: Block.Stone, name: 'stone', korName: '돌', renderClass: 'opaque', solid: true, opaque: true, replaceable: false, breakable: true, placeable: true, tint: null, supportOn: null, tiles: t('stone') }),
  def({ id: Block.Cobble, name: 'cobble', korName: '조약돌', renderClass: 'opaque', solid: true, opaque: true, replaceable: false, breakable: true, placeable: true, tint: null, supportOn: null, tiles: t('cobble') }),
  def({ id: Block.Sand, name: 'sand', korName: '모래', renderClass: 'opaque', solid: true, opaque: true, replaceable: false, breakable: true, placeable: true, tint: null, supportOn: null, tiles: t('sand') }),
  def({ id: Block.Sandstone, name: 'sandstone', korName: '사암', renderClass: 'opaque', solid: true, opaque: true, replaceable: false, breakable: true, placeable: true, tint: null, supportOn: null, tiles: { top: 'sandstone_top', side: 'sandstone', bottom: 'sandstone_top' } }),
  def({ id: Block.SnowGrass, name: 'snow_grass', korName: '눈 잔디', renderClass: 'opaque', solid: true, opaque: true, replaceable: false, breakable: true, placeable: true, tint: null, supportOn: null, tiles: { top: 'snow', side: 'snow_side', bottom: 'dirt' } }),
  def({ id: Block.Log, name: 'log', korName: '원목', renderClass: 'opaque', solid: true, opaque: true, replaceable: false, breakable: true, placeable: true, tint: null, supportOn: null, tiles: { top: 'log_top', side: 'log_side', bottom: 'log_top' } }),
  def({ id: Block.Leaves, name: 'leaves', korName: '잎', renderClass: 'cutout', solid: true, opaque: false, replaceable: true, breakable: true, placeable: true, tint: 'all', supportOn: null, tiles: t('leaves') }),
  def({ id: Block.Planks, name: 'planks', korName: '판자', renderClass: 'opaque', solid: true, opaque: true, replaceable: false, breakable: true, placeable: true, tint: null, supportOn: null, tiles: t('planks') }),
  def({ id: Block.Glass, name: 'glass', korName: '유리', renderClass: 'cutout', solid: true, opaque: false, replaceable: false, breakable: true, placeable: true, tint: null, supportOn: null, tiles: t('glass') }),
  def({ id: Block.Brick, name: 'brick', korName: '벽돌', renderClass: 'opaque', solid: true, opaque: true, replaceable: false, breakable: true, placeable: true, tint: null, supportOn: null, tiles: t('brick') }),
  def({ id: Block.CoalOre, name: 'coal_ore', korName: '석탄 광석', renderClass: 'opaque', solid: true, opaque: true, replaceable: false, breakable: true, placeable: true, tint: null, supportOn: null, tiles: t('coal_ore') }),
  def({ id: Block.IronOre, name: 'iron_ore', korName: '철 광석', renderClass: 'opaque', solid: true, opaque: true, replaceable: false, breakable: true, placeable: true, tint: null, supportOn: null, tiles: t('iron_ore') }),
  def({ id: Block.GoldOre, name: 'gold_ore', korName: '금 광석', renderClass: 'opaque', solid: true, opaque: true, replaceable: false, breakable: true, placeable: true, tint: null, supportOn: null, tiles: t('gold_ore') }),
  def({ id: Block.DiamondOre, name: 'diamond_ore', korName: '다이아 광석', renderClass: 'opaque', solid: true, opaque: true, replaceable: false, breakable: true, placeable: true, tint: null, supportOn: null, tiles: t('diamond_ore') }),
  def({ id: Block.Bedrock, name: 'bedrock', korName: '베드락', renderClass: 'opaque', solid: true, opaque: true, replaceable: false, breakable: false, placeable: false, tint: null, supportOn: null, tiles: t('bedrock') }),
  def({ id: Block.Water, name: 'water', korName: '물', renderClass: 'water', solid: false, opaque: false, replaceable: true, breakable: false, placeable: true, tint: null, supportOn: null, tiles: t('water') }),
  def({ id: Block.Cactus, name: 'cactus', korName: '선인장', renderClass: 'opaque', solid: true, opaque: true, replaceable: false, breakable: true, placeable: true, tint: null, supportOn: null, tiles: { top: 'cactus_top', side: 'cactus_side', bottom: 'cactus_top' } }),
  def({ id: Block.Flower, name: 'flower', korName: '꽃', renderClass: 'cross', solid: false, opaque: false, replaceable: true, breakable: true, placeable: true, tint: null, supportOn: SOIL, tiles: t('flower') }),
  def({ id: Block.TallGrass, name: 'tall_grass', korName: '참억새', renderClass: 'cross', solid: false, opaque: false, replaceable: true, breakable: true, placeable: true, tint: 'all', supportOn: SOIL, tiles: t('tall_grass') }),
]

export function blockDef(id: number): BlockDef {
  return BLOCKS[id] ?? BLOCKS[Block.Air]
}

export function isOpaque(id: number): boolean {
  if (id === UNLOADED) return true // 프론티어 면은 메시하지 않음 (§2.5)
  return BLOCKS[id]?.opaque ?? false
}

/** 인벤토리 팔레트 목록 (설치 가능 블록) */
export const PALETTE: readonly number[] = BLOCKS.filter((b) => b.placeable).map((b) => b.id)

/** 기본 핫바 구성 (PLAN.md §1.1) */
export const DEFAULT_HOTBAR: readonly number[] = [
  Block.Grass, Block.Dirt, Block.Stone, Block.Cobble, Block.Planks,
  Block.Glass, Block.Brick, Block.Log, Block.Water,
]
