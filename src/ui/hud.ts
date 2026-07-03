// DOM 기반 HUD/UI (PLAN.md §1.1) — 크로스헤어·핫바·인벤토리·메뉴·F3·오버레이

import { Block, PALETTE, blockDef } from '../voxel/blocks'
import { extractTile, type Atlas } from '../textures/atlas'
import { TILE_INDEX, TILE_SIZE } from '../textures/tiles'

// 아이콘용 sRGB 근사 틴트 (평원 기준)
const ICON_TINT: [number, number, number] = [116, 190, 82]

export type OverlayName = 'start' | 'pause' | 'inventory' | 'none'

export interface HudCallbacks {
  onResume: () => void
  onTimePreset: (tod: number) => void
  onExport: () => void
  onImport: (file: File) => void
  onNewWorld: (seedText: string) => void
  onPaletteAssign: (blockId: number, slot: number | null) => void // slot null = 현재 선택 칸
}

export class Hud {
  private readonly atlas: Atlas
  private readonly cb: HudCallbacks
  private readonly root: HTMLElement
  private hotbarEl!: HTMLElement
  private nameEl!: HTMLElement
  private f3El!: HTMLElement
  private underwaterEl!: HTMLElement
  private overlays!: Record<Exclude<OverlayName, 'none'>, HTMLElement>
  private helpEl!: HTMLElement
  private saveNoteEl!: HTMLElement
  private nameTimer = 0
  private iconCache = new Map<number, HTMLCanvasElement>()
  hoveredPalette: number | null = null

  constructor(atlas: Atlas, cb: HudCallbacks) {
    this.atlas = atlas
    this.cb = cb
    this.root = document.getElementById('ui')!
    this.build()
  }

  /** 매 호출 새 캔버스 반환 — cloneNode 는 캔버스 비트맵을 복사하지 않는다 */
  private icon(id: number): HTMLCanvasElement {
    const cached = this.iconCache.get(id)
    if (cached) {
      const copy = document.createElement('canvas')
      copy.width = copy.height = TILE_SIZE
      copy.className = 'blockicon'
      copy.getContext('2d')!.drawImage(cached, 0, 0)
      return copy
    }
    const def = blockDef(id)
    const tileName = id === Block.Grass ? 'grass_side' : def.tiles.side
    const px = extractTile(this.atlas, TILE_INDEX[tileName])
    const data = new Uint8ClampedArray(px)
    if (def.tint === 'all') {
      for (let i = 0; i < data.length; i += 4) {
        data[i] = (data[i] * ICON_TINT[0]) / 255
        data[i + 1] = (data[i + 1] * ICON_TINT[1]) / 255
        data[i + 2] = (data[i + 2] * ICON_TINT[2]) / 255
      }
    }
    const canvas = document.createElement('canvas')
    canvas.width = TILE_SIZE
    canvas.height = TILE_SIZE
    canvas.className = 'blockicon'
    canvas.getContext('2d')!.putImageData(new ImageData(data, TILE_SIZE, TILE_SIZE), 0, 0)
    this.iconCache.set(id, canvas)
    return this.icon(id) // 캐시 후 복사본 반환
  }

  private build(): void {
    this.root.insertAdjacentHTML('beforeend', `
      <div id="crosshair">+</div>
      <div id="hotbar"></div>
      <div id="blockname"></div>
      <div id="f3" class="hidden"></div>
      <div id="underwater" class="hidden"></div>
      <div id="savenote"></div>
      <div id="overlay-start" class="overlay">
        <div class="panel">
          <h1>Voxelcraft</h1>
          <p class="sub">브라우저 복셀 샌드박스 프로토타입</p>
          <div id="controls-help">${CONTROLS_HTML}</div>
          <button id="btn-start" class="primary">클릭하여 시작</button>
        </div>
      </div>
      <div id="overlay-pause" class="overlay hidden">
        <div class="panel">
          <h2>일시정지</h2>
          <button id="btn-resume" class="primary">계속하기</button>
          <button id="btn-help">조작법</button>
          <div class="row"><span>시간</span>
            <button id="btn-morning">아침</button>
            <button id="btn-noon">정오</button>
          </div>
          <button id="btn-export">월드 내보내기 (.vcworld)</button>
          <label class="filebtn"><input type="file" id="input-import" accept=".vcworld" hidden>월드 가져오기</label>
          <div class="row">
            <input type="text" id="input-seed" placeholder="새 시드">
            <button id="btn-newworld" class="danger">새 월드</button>
          </div>
          <div id="pause-help" class="hidden">${CONTROLS_HTML}</div>
        </div>
      </div>
      <div id="overlay-inventory" class="overlay hidden">
        <div class="panel">
          <h2>블록 팔레트 <span class="sub">클릭 = 선택 칸에 배정 · 호버+숫자키 = 해당 칸에 배정 · E 닫기</span></h2>
          <div id="palette"></div>
          <div id="inv-hotbar"></div>
        </div>
      </div>
    `)
    this.hotbarEl = document.getElementById('hotbar')!
    this.nameEl = document.getElementById('blockname')!
    this.f3El = document.getElementById('f3')!
    this.underwaterEl = document.getElementById('underwater')!
    this.saveNoteEl = document.getElementById('savenote')!
    this.helpEl = document.getElementById('pause-help')!
    this.overlays = {
      start: document.getElementById('overlay-start')!,
      pause: document.getElementById('overlay-pause')!,
      inventory: document.getElementById('overlay-inventory')!,
    }

    document.getElementById('btn-resume')!.addEventListener('click', () => this.cb.onResume())
    document.getElementById('btn-help')!.addEventListener('click', () => this.helpEl.classList.toggle('hidden'))
    document.getElementById('btn-morning')!.addEventListener('click', () => this.cb.onTimePreset(0.3))
    document.getElementById('btn-noon')!.addEventListener('click', () => this.cb.onTimePreset(0.5))
    document.getElementById('btn-export')!.addEventListener('click', () => this.cb.onExport())
    document.getElementById('input-import')!.addEventListener('change', (e) => {
      const file = (e.target as HTMLInputElement).files?.[0]
      if (file) this.cb.onImport(file)
    })
    document.getElementById('btn-newworld')!.addEventListener('click', () => {
      const seedText = (document.getElementById('input-seed') as HTMLInputElement).value || String(Date.now())
      if (confirm('현재 월드를 삭제하고 새 월드를 만들까요? (내보내기로 백업 가능)')) {
        this.cb.onNewWorld(seedText)
      }
    })

    // 팔레트
    const paletteEl = document.getElementById('palette')!
    for (const id of PALETTE) {
      const cell = document.createElement('div')
      cell.className = 'palette-cell'
      cell.title = blockDef(id).korName
      cell.appendChild(this.icon(id))
      const label = document.createElement('span')
      label.textContent = blockDef(id).korName
      cell.appendChild(label)
      cell.addEventListener('click', () => this.cb.onPaletteAssign(id, null))
      cell.addEventListener('mouseenter', () => { this.hoveredPalette = id })
      cell.addEventListener('mouseleave', () => { if (this.hoveredPalette === id) this.hoveredPalette = null })
      paletteEl.appendChild(cell)
    }
  }

  updateHotbar(hotbar: readonly number[], selected: number): void {
    for (const el of [this.hotbarEl, document.getElementById('inv-hotbar')!]) {
      el.innerHTML = ''
      hotbar.forEach((id, i) => {
        const slot = document.createElement('div')
        slot.className = 'slot' + (i === selected ? ' selected' : '')
        if (id !== Block.Air) slot.appendChild(this.icon(id))
        const num = document.createElement('em')
        num.textContent = String(i + 1)
        slot.appendChild(num)
        el.appendChild(slot)
      })
    }
    const sel = hotbar[selected]
    this.toastName(sel !== Block.Air ? blockDef(sel).korName : '')
  }

  toastName(name: string): void {
    this.nameEl.textContent = name
    this.nameEl.style.opacity = '1'
    clearTimeout(this.nameTimer)
    this.nameTimer = window.setTimeout(() => { this.nameEl.style.opacity = '0' }, 1500)
  }

  showOverlay(name: OverlayName): void {
    for (const [k, el] of Object.entries(this.overlays)) {
      el.classList.toggle('hidden', k !== name)
    }
  }

  setF3(visible: boolean, text?: string): void {
    this.f3El.classList.toggle('hidden', !visible)
    if (text !== undefined) this.f3El.textContent = text
  }

  setUnderwater(on: boolean): void {
    this.underwaterEl.classList.toggle('hidden', !on)
  }

  saveNote(text: string): void {
    this.saveNoteEl.textContent = text
    this.saveNoteEl.style.opacity = '1'
    setTimeout(() => { this.saveNoteEl.style.opacity = '0' }, 1200)
  }
}

const CONTROLS_HTML = `
<table class="controls">
  <tr><td>WASD / 마우스</td><td>이동 / 시점</td></tr>
  <tr><td>W 더블탭</td><td>달리기</td></tr>
  <tr><td>Space · 더블탭</td><td>점프 · 비행 토글 (비행 중 Space/Shift 상승·하강)</td></tr>
  <tr><td>좌클릭(홀드) / 우클릭(홀드)</td><td>파괴 / 설치</td></tr>
  <tr><td>휠클릭</td><td>블록 픽</td></tr>
  <tr><td>1–9 · 휠</td><td>핫바 선택</td></tr>
  <tr><td>E / Esc</td><td>인벤토리 / 일시정지</td></tr>
  <tr><td>T / R / F3</td><td>시간 스킵 / 리스폰 / 디버그</td></tr>
  <tr><td>물</td><td>물 블록 선택 중에만 물을 조준·제거할 수 있어요</td></tr>
</table>`
