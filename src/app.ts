// 조립 루트 + 게임 루프 (PLAN.md §2.9) — 고정 60Hz 틱, 렌더는 rAF, 테스트 모드(?test=1)

import * as THREE from 'three'
import {
  DAY_TICKS, MAX_ACCUM, PLACE_REPEAT_TICKS, RADIUS_MESH, SAVE_FLUSH_INTERVAL_TICKS,
  SAVE_VERSION, STEP, VOID_RESPAWN_Y, WORLDGEN_VERSION,
} from './core/config'
import { hashString } from './core/rng'
import { Block } from './voxel/blocks'
import { World } from './voxel/world'
import { Generator, findSpawn } from './worldgen/terrain'
import { buildAtlas } from './textures/atlas'
import { createPlayer, stepPlayer, type PlayerState } from './player/physics'
import { aimRay, pickBlock, tryBreak, tryPlace } from './player/interact'
import { SaveStore, type MetaRecord } from './persist/db'
import { buildExport, parseImport } from './persist/exportImport'
import { ChunkRenderer } from './render/chunkRenderer'
import { ChunkManager } from './render/chunkManager'
import { Sky } from './render/sky'
import { Hud } from './ui/hud'
import { Input } from './ui/input'

const LOOK_SENS = 0.0023
const FOG_NEAR = 100
const FOG_FAR = 140
const WATER_FOG = new THREE.Color(0.04, 0.13, 0.32)

export async function startGame(): Promise<void> {
  const params = new URLSearchParams(location.search)
  const testMode = params.get('test') === '1'

  // ---- 저장/메타 부트 ----
  const store = new SaveStore()
  await store.open()
  if (params.get('fresh') === '1') await store.clearAll()

  let meta = await store.loadMeta()
  const seedParam = params.get('seed')
  if (seedParam !== null) {
    const seedNum = /^\d+$/.test(seedParam) ? Number(seedParam) >>> 0 : hashString(seedParam)
    if (!meta || meta.seed !== seedNum) {
      await store.clearAll()
      meta = null
      params.set('__newseed', String(seedNum))
    }
  }
  if (!meta) {
    const seed = params.get('__newseed') !== null
      ? Number(params.get('__newseed'))
      : seedParam !== null
        ? (/^\d+$/.test(seedParam) ? Number(seedParam) >>> 0 : hashString(seedParam))
        : (Date.now() >>> 0)
    const g = new Generator(seed)
    const spawn = findSpawn(g)
    meta = {
      saveVersion: SAVE_VERSION,
      worldgenVersion: WORLDGEN_VERSION,
      seed,
      spawn,
      player: { x: spawn.x, y: spawn.y, z: spawn.z, yaw: 0, pitch: 0, fly: false },
      hotbar: [Block.Grass, Block.Dirt, Block.Stone, Block.Cobble, Block.Planks, Block.Glass, Block.Brick, Block.Log, Block.Water],
      selectedSlot: 0,
      timeTicks: Math.floor(DAY_TICKS * 0.3), // 아침 시작
    }
    await store.saveMeta(meta)
  }

  // ---- 월드·생성기 ----
  const gen = new Generator(meta.seed)
  const world = new World()
  const getBlock = (x: number, y: number, z: number) => world.getBlock(x, y, z)

  // ---- three ----
  const canvas = document.getElementById('game') as HTMLCanvasElement
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.setSize(innerWidth, innerHeight)
  const scene = new THREE.Scene()
  const fog = new THREE.Fog(0x88aaff, FOG_NEAR, FOG_FAR)
  scene.fog = fog
  const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.08, 2500)
  camera.rotation.order = 'YXZ'
  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight)
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
  })

  const atlas = buildAtlas()
  const chunkRenderer = new ChunkRenderer(scene, atlas)
  const sky = new Sky(scene, atlas)
  const workerCount = Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 4) - 1))
  const chunkMgr = new ChunkManager(world, gen, store, chunkRenderer, workerCount)

  // 조준 하이라이트
  const highlight = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.002, 1.002, 1.002)),
    new THREE.LineBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.7 }),
  )
  highlight.visible = false
  scene.add(highlight)

  // ---- 플레이어·게임 상태 ----
  const player: PlayerState = createPlayer(meta.player.x, meta.player.y, meta.player.z)
  player.yaw = meta.player.yaw
  player.pitch = meta.player.pitch
  player.flying = meta.player.fly
  let hotbar = meta.hotbar.slice()
  let selected = meta.selectedSlot
  let timeTicks = meta.timeTicks
  let tickCount = 0
  let f3Visible = false
  let lastBreakKey: string | null = null
  let placeTimer = 0
  let prevRight = false
  let saveCounter = 0
  let injectedBreak = false
  let injectedPlace = false
  let lastLight = 1

  const currentMeta = (): MetaRecord => ({
    saveVersion: SAVE_VERSION,
    worldgenVersion: WORLDGEN_VERSION,
    seed: meta!.seed,
    spawn: meta!.spawn,
    player: { x: player.x, y: player.y, z: player.z, yaw: player.yaw, pitch: player.pitch, fly: player.flying },
    hotbar,
    selectedSlot: selected,
    timeTicks,
  })

  async function flushSave(note = false): Promise<void> {
    const dirty = chunkMgr.collectDirty()
    await store.saveChunks(dirty)
    chunkMgr.markClean()
    await store.saveMeta(currentMeta())
    if (note && dirty.length > 0) hud.saveNote('저장됨')
  }

  function respawn(): void {
    void flushSave() // 순간이동 직전 플러시 (§2.11 ②)
    player.x = meta!.spawn.x
    player.y = meta!.spawn.y
    player.z = meta!.spawn.z
    player.vx = player.vy = player.vz = 0
    player.frozen = true
  }

  function teleport(x: number, y: number, z: number): void {
    void flushSave()
    player.x = x; player.y = y; player.z = z
    player.vx = player.vy = player.vz = 0
    player.frozen = true
  }

  function applyEdits(edits: Array<{ x: number; y: number; z: number; placed: number }>): boolean {
    let any = false
    for (const e of edits) {
      const affected = world.setBlock(e.x, e.y, e.z, e.placed)
      if (affected) {
        chunkMgr.applyEdit(affected)
        any = true
      }
    }
    return any
  }

  function selectSlot(i: number): void {
    selected = ((i % 9) + 9) % 9
    hud.updateHotbar(hotbar, selected)
  }

  // ---- UI ----
  const hud = new Hud(atlas, {
    onResume: () => input.requestLock(),
    onTimePreset: (tod) => { timeTicks = Math.floor(tod * DAY_TICKS) },
    onExport: () => { void doExport() },
    onImport: (file) => { void doImport(file) },
    onNewWorld: (seedText) => { void doNewWorld(seedText) },
    onPaletteAssign: (blockId, slot) => {
      hotbar[slot ?? selected] = blockId
      hud.updateHotbar(hotbar, selected)
    },
  })

  const input = new Input(canvas, {
    onModeChange: (mode) => {
      hud.showOverlay(mode === 'playing' ? 'none' : mode === 'paused' ? 'pause' : mode === 'inventory' ? 'inventory' : 'start')
      if (mode === 'paused') void flushSave()
    },
    onHotbarScroll: (dir) => selectSlot(selected + dir),
    onHotbarKey: (slot) => {
      if (input.mode === 'inventory' && hud.hoveredPalette !== null) {
        hotbar[slot] = hud.hoveredPalette // 호버+숫자키 배정 (§1.1)
        hud.updateHotbar(hotbar, selected)
      } else {
        selectSlot(slot)
      }
    },
    onToggleInventory: () => {
      if (input.mode === 'playing') input.programmaticExit()
      else if (input.mode === 'inventory') input.requestLock()
    },
    onDebugToggle: () => { f3Visible = !f3Visible; hud.setF3(f3Visible) },
    onTimeSkip: () => { timeTicks += Math.floor(DAY_TICKS / 10) },
    onRespawn: () => respawn(),
    onPick: () => {
      const r = pickBlock(getBlock, player, hotbar, selected)
      if (r) {
        hotbar = r.hotbar
        selectSlot(r.selected)
      }
    },
  })
  document.getElementById('btn-start')!.addEventListener('click', () => input.requestLock())
  hud.updateHotbar(hotbar, selected)
  hud.showOverlay(testMode ? 'none' : 'start') // 테스트 모드는 오버레이 없이 (화면 검증용)

  async function doExport(): Promise<void> {
    await flushSave()
    const chunks = await store.allChunks()
    const bytes = await buildExport(currentMeta(), chunks)
    const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/octet-stream' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `voxelcraft-${meta!.seed}-${new Date().toISOString().slice(0, 10)}.vcworld`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  async function doImport(file: File): Promise<void> {
    try {
      const parsed = await parseImport(new Uint8Array(await file.arrayBuffer()))
      await store.clearAll()
      await store.saveMeta(parsed.meta)
      const entries = parsed.chunks.map((c) => {
        const [cx, cz] = c.key.split(',').map(Number)
        return { cx, cz, rec: c.rec }
      })
      await store.saveChunks(entries)
      location.href = location.pathname // 파라미터 제거 후 리로드
    } catch (err) {
      alert(`가져오기 실패: ${(err as Error).message}`)
    }
  }

  async function doNewWorld(seedText: string): Promise<void> {
    const seed = /^\d+$/.test(seedText) ? Number(seedText) >>> 0 : hashString(seedText)
    const g = new Generator(seed)
    const spawn = findSpawn(g)
    await store.clearAll()
    await store.saveMeta({
      saveVersion: SAVE_VERSION, worldgenVersion: WORLDGEN_VERSION, seed, spawn,
      player: { x: spawn.x, y: spawn.y, z: spawn.z, yaw: 0, pitch: 0, fly: false },
      hotbar: [Block.Grass, Block.Dirt, Block.Stone, Block.Cobble, Block.Planks, Block.Glass, Block.Brick, Block.Log, Block.Water],
      selectedSlot: 0,
      timeTicks: Math.floor(DAY_TICKS * 0.3),
    })
    location.href = location.pathname
  }

  // ---- 고정 스텝 틱 (§2.9) ----
  function tick(): void {
    const playing = input.mode === 'playing' || testMode

    if (playing) {
      if (input.consumeFlyToggle()) {
        player.flying = !player.flying
        if (player.flying) player.vy = 0
      }
      stepPlayer(player, input.intents(), getBlock)

      // 낙하 가드 (§1.1)
      if (player.y < VOID_RESPAWN_Y) respawn()

      const holdingWater = hotbar[selected] === Block.Water
      // 홀드 연속 파괴 — 조준 대상이 바뀔 때마다 (§1.1)
      if (input.leftHeld || injectedBreak) {
        const hit = aimRay(getBlock, player, holdingWater)
        const key = hit ? `${hit.x},${hit.y},${hit.z}` : null
        if (key && key !== lastBreakKey) {
          const edits = tryBreak(getBlock, player, holdingWater)
          if (edits && applyEdits(edits)) lastBreakKey = key
        }
        if (!key) lastBreakKey = null
      } else {
        lastBreakKey = null
      }
      // 홀드 반복 설치 — 15틱 주기 (§1.1)
      const rightNow = input.rightHeld || injectedPlace
      if (rightNow) {
        if (!prevRight) placeTimer = 0
        if (placeTimer <= 0) {
          const edit = tryPlace(getBlock, player, hotbar[selected])
          if (edit && applyEdits([edit])) placeTimer = PLACE_REPEAT_TICKS
        } else {
          placeTimer--
        }
      }
      prevRight = rightNow
      injectedBreak = false
      injectedPlace = false
    }

    chunkMgr.update(player.x, player.z)
    timeTicks++
    tickCount++

    // 자동저장 (5초 주기, §2.11)
    if (++saveCounter >= SAVE_FLUSH_INTERVAL_TICKS) {
      saveCounter = 0
      void flushSave(true)
    }
  }

  // ---- 렌더 루프 ----
  let accum = 0
  let lastT = performance.now()
  let fpsEma = 60
  function frame(now: number): void {
    const dt = Math.min((now - lastT) / 1000, MAX_ACCUM)
    lastT = now
    fpsEma = fpsEma * 0.95 + (1 / Math.max(dt, 1e-4)) * 0.05

    if (!testMode) {
      accum += dt
      while (accum >= STEP) {
        tick()
        accum -= STEP
      }
    } else {
      // 테스트 모드: 게임 틱은 수동(__voxel.tick)이지만 스트리밍은 프레임마다 진행
      // (§2.9 — 스트리밍은 결정적 물리 상태가 아님)
      chunkMgr.update(player.x, player.z)
    }

    // 카메라 회전 — 렌더 프레임 적용 (§2.9)
    if (input.mode === 'playing') {
      const [dx, dy] = input.consumeLook()
      player.yaw -= dx * LOOK_SENS
      player.pitch -= dy * LOOK_SENS
      const lim = Math.PI / 2 - 0.01
      player.pitch = Math.max(-lim, Math.min(lim, player.pitch))
    }
    camera.position.set(player.x, player.y + 1.62, player.z)
    camera.rotation.y = player.yaw
    camera.rotation.x = player.pitch

    // 하늘·조명·안개 (§2.10)
    const skyState = sky.update(timeTicks, camera.position)
    lastLight = skyState.light
    chunkRenderer.setLight(skyState.light)
    if (player.eyeInWater) {
      fog.color.copy(WATER_FOG).multiplyScalar(skyState.light)
      fog.near = 2
      fog.far = 24
    } else {
      fog.color.copy(skyState.fogColor)
      fog.near = FOG_NEAR
      fog.far = FOG_FAR
    }
    hud.setUnderwater(player.eyeInWater)

    // 조준 하이라이트
    const hit = input.mode === 'playing' || testMode
      ? aimRay(getBlock, player, hotbar[selected] === Block.Water)
      : null
    if (hit) {
      highlight.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5)
      highlight.visible = true
    } else {
      highlight.visible = false
    }

    if (f3Visible) {
      const tod = ((timeTicks % DAY_TICKS) / DAY_TICKS).toFixed(3)
      hud.setF3(true, [
        `fps ${fpsEma.toFixed(0)} | tick ${tickCount}`,
        `pos ${player.x.toFixed(1)}, ${player.y.toFixed(1)}, ${player.z.toFixed(1)} ${player.flying ? '[비행]' : ''}${player.inWater ? '[수중]' : ''}`,
        `yaw ${player.yaw.toFixed(2)} pitch ${player.pitch.toFixed(2)}`,
        `청크 로드 ${chunkMgr.loadedColumnCount} / 메시 ${chunkRenderer.meshedCount} / 큐 ${chunkMgr.queueDepth}`,
        `drawcalls ${renderer.info.render.calls} tris ${renderer.info.render.triangles}`,
        `tod ${tod} light ${skyState.light.toFixed(2)} seed ${meta!.seed}`,
      ].join('\n'))
    }

    renderer.render(scene, camera)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)

  // ---- 이탈 시 플러시 (§2.11) ----
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushSave()
  })
  addEventListener('pagehide', () => { void flushSave() })
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    void flushSave()
    alert('그래픽 컨텍스트가 손실되었습니다. 저장 후 새로고침합니다.')
    location.reload()
  })

  // ---- 테스트 훅 (§2.9) ----
  const fnv1a = (data: Uint8Array): string => {
    let h = 0x811c9dc5
    for (let i = 0; i < data.length; i++) {
      h ^= data[i]
      h = Math.imul(h, 0x01000193)
    }
    return (h >>> 0).toString(16)
  }

  ;(window as unknown as Record<string, unknown>).__voxel = {
    testMode,
    tick: async (n: number) => {
      if (!testMode) throw new Error('tick() 은 ?test=1 에서만')
      for (let i = 0; i < n; i++) {
        tick()
        if (i % 30 === 29) await new Promise((r) => setTimeout(r, 0)) // 워커 메시지 배달 양보
      }
    },
    waitForChunks: (cx: number, cz: number, r: number) => chunkMgr.waitForChunks(cx, cz, Math.min(r, RADIUS_MESH)),
    awaitChunksIdle: () => chunkMgr.awaitChunksIdle(),
    setInput: (intents: Record<string, boolean> | null) => { input.injected = intents },
    look: (dyaw: number, dpitch: number) => {
      player.yaw += dyaw
      player.pitch = Math.max(-1.55, Math.min(1.55, player.pitch + dpitch))
    },
    setYawPitch: (yaw: number, pitch: number) => { player.yaw = yaw; player.pitch = pitch },
    teleport,
    respawn,
    getBlock,
    setBlock: (x: number, y: number, z: number, id: number) => {
      const affected = world.setBlock(x, y, z, id)
      if (affected) chunkMgr.applyEdit(affected)
      return affected !== null
    },
    doBreak: () => { injectedBreak = true },
    doPlace: () => { injectedPlace = true },
    aim: () => aimRay(getBlock, player, hotbar[selected] === Block.Water),
    tryPlaceNow: () => tryPlace(getBlock, player, hotbar[selected]),
    selectSlot,
    hashChunk: (cx: number, cz: number) => {
      const c = world.getChunk(cx, cz)
      return c ? fnv1a(c.voxels) : null
    },
    getMeshVersion: (cx: number, cz: number) => world.getChunk(cx, cz)?.meshRevision ?? null,
    loadedColumnCount: () => chunkMgr.loadedColumnCount,
    flushSave: () => flushSave(),
    exportBytes: async () => {
      await flushSave()
      const chunks = await store.allChunks()
      return Array.from(await buildExport(currentMeta(), chunks))
    },
    importBytes: async (bytes: number[]) => {
      const parsed = await parseImport(new Uint8Array(bytes))
      await store.clearAll()
      await store.saveMeta(parsed.meta)
      await store.saveChunks(parsed.chunks.map((c) => {
        const [cx, cz] = c.key.split(',').map(Number)
        return { cx, cz, rec: c.rec }
      }))
    },
    clearSave: async () => { await store.clearAll() },
    setTime: (tod: number) => { timeTicks = Math.floor(tod * DAY_TICKS) },
    state: () => ({
      x: player.x, y: player.y, z: player.z,
      yaw: player.yaw, pitch: player.pitch,
      flying: player.flying, onGround: player.onGround,
      inWater: player.inWater, eyeInWater: player.eyeInWater, frozen: player.frozen,
      timeTicks, tod: (timeTicks % DAY_TICKS) / DAY_TICKS, light: lastLight,
      hotbar: hotbar.slice(), selected,
      seed: meta!.seed,
      loaded: chunkMgr.loadedColumnCount, meshed: chunkRenderer.meshedCount, queue: chunkMgr.queueDepth,
      mode: input.mode,
    }),
  }
}
