// 게임플레이 상수 중앙 관리 (PLAN.md §1.5)

export const CHUNK_X = 16
export const CHUNK_Y = 128
export const CHUNK_Z = 16
export const CHUNK_VOLUME = CHUNK_X * CHUNK_Y * CHUNK_Z // 32768

export const SEA_LEVEL = 48
export const BEDROCK_Y = 0

// 반경 체계 (체비쇼프 청크 거리, PLAN.md §2.8)
export const RADIUS_MESH = 8
export const RADIUS_GEN = 9
export const RADIUS_UNLOAD = 10

// 플레이어 (PLAN.md §1.5)
export const PLAYER_WIDTH = 0.6
export const PLAYER_HEIGHT = 1.8
export const PLAYER_EYE = 1.62
export const WALK_SPEED = 4.3
export const SPRINT_SPEED = 5.6
export const FLY_SPEED = 10.9
export const GRAVITY = -28
export const JUMP_VELOCITY = 8.4
export const REACH = 5

// 루프/시간 (PLAN.md §2.9)
export const TICK_RATE = 60
export const STEP = 1 / TICK_RATE
export const MAX_ACCUM = 0.25
export const DAY_TICKS = 36_000 // 600초 사이클
export const PLACE_REPEAT_TICKS = 15 // 0.25초 (60Hz 기준)

// 안전장치
export const VOID_RESPAWN_Y = -16
export const SOFT_LIMIT_XZ = 30_000

// 저장
export const SAVE_FLUSH_INTERVAL_TICKS = 5 * TICK_RATE
export const SAVE_VERSION = 1
export const WORLDGEN_VERSION = 1
export const CHUNK_CODEC_VERSION = 1
export const FILE_VERSION = 1
