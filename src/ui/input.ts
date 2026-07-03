// 입력 추상화 + 포인터락 상태 머신 (PLAN.md §2.9)
// 일시정지 = pointerlockchange 기준 (포인터락 중 Esc keydown 은 페이지에 전달되지 않음)

import type { MoveIntents } from '../player/physics'

export type UiMode = 'start' | 'playing' | 'paused' | 'inventory'

const DOUBLE_TAP_MS = 260
const DELTA_CLAMP = 200

export interface InputCallbacks {
  onModeChange: (mode: UiMode) => void
  onHotbarScroll: (dir: 1 | -1) => void
  onHotbarKey: (slot: number) => void // 0..8 — playing/inventory 공용
  onToggleInventory: () => void
  onDebugToggle: () => void
  onTimeSkip: () => void
  onRespawn: () => void
  onPick: () => void
}

export class Input {
  mode: UiMode = 'start'
  private readonly canvas: HTMLCanvasElement
  private readonly cb: InputCallbacks
  private readonly keys = new Set<string>()
  leftHeld = false
  rightHeld = false
  private lookDx = 0
  private lookDy = 0
  private skipFrames = 0
  private lastW = 0
  private lastSpace = 0
  sprint = false
  flyToggleRequested = false
  private programmaticUnlock = false
  /** 테스트 모드 — 장치 입력 대신 주입된 intents 사용 */
  injected: Partial<MoveIntents> | null = null

  constructor(canvas: HTMLCanvasElement, cb: InputCallbacks) {
    this.canvas = canvas
    this.cb = cb

    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement === canvas) {
        this.setMode('playing')
        this.skipFrames = 1 // 락 직후 델타 스파이크 무시 (§2.9)
      } else if (this.mode === 'playing') {
        // 앱이 요청하지 않은 락 상실 (Esc 등) → 일시정지
        this.setMode(this.programmaticUnlock ? 'inventory' : 'paused')
        this.programmaticUnlock = false
        this.releaseAll()
      }
    })
    document.addEventListener('pointerlockerror', () => {
      // 재진입 쿨다운 (~1초, 전 브라우저) — 오버레이 유지, 재클릭 유도
      if (this.mode === 'playing') this.setMode('paused')
    })

    document.addEventListener('mousemove', (e) => {
      if (this.mode !== 'playing') return
      if (this.skipFrames > 0) { this.skipFrames--; return }
      this.lookDx += clamp(e.movementX, DELTA_CLAMP)
      this.lookDy += clamp(e.movementY, DELTA_CLAMP)
    })
    document.addEventListener('mousedown', (e) => {
      if (this.mode !== 'playing') return
      if (e.button === 0) this.leftHeld = true
      else if (e.button === 2) this.rightHeld = true
      else if (e.button === 1) { e.preventDefault(); this.cb.onPick() }
    })
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.leftHeld = false
      else if (e.button === 2) this.rightHeld = false
    })
    document.addEventListener('contextmenu', (e) => e.preventDefault())
    document.addEventListener('wheel', (e) => {
      if (this.mode !== 'playing' && this.mode !== 'inventory') return
      this.cb.onHotbarScroll(e.deltaY > 0 ? 1 : -1)
    }, { passive: true })

    document.addEventListener('keydown', (e) => {
      if (e.repeat) return
      const code = e.code
      if (this.mode === 'playing') {
        this.keys.add(code)
        if (code === 'KeyW') {
          const now = performance.now()
          if (now - this.lastW < DOUBLE_TAP_MS) this.sprint = true
          this.lastW = now
        }
        if (code === 'Space') {
          const now = performance.now()
          if (now - this.lastSpace < DOUBLE_TAP_MS) this.flyToggleRequested = true
          this.lastSpace = now
        }
        if (code.startsWith('Digit')) {
          const n = Number(code.slice(5))
          if (n >= 1 && n <= 9) this.cb.onHotbarKey(n - 1)
        }
        if (code === 'KeyE') this.cb.onToggleInventory()
        if (code === 'F3') { e.preventDefault(); this.cb.onDebugToggle() }
        if (code === 'KeyT') this.cb.onTimeSkip()
        if (code === 'KeyR') this.cb.onRespawn()
      } else if (this.mode === 'inventory') {
        if (code === 'KeyE' || code === 'Escape') this.cb.onToggleInventory()
        if (code.startsWith('Digit')) {
          const n = Number(code.slice(5))
          if (n >= 1 && n <= 9) this.cb.onHotbarKey(n - 1)
        }
      }
    })
    document.addEventListener('keyup', (e) => {
      this.keys.delete(e.code)
      if (e.code === 'KeyW') this.sprint = false
    })
  }

  private releaseAll(): void {
    this.keys.clear()
    this.leftHeld = false
    this.rightHeld = false
    this.sprint = false
  }

  private setMode(mode: UiMode): void {
    this.mode = mode
    this.cb.onModeChange(mode)
  }

  /** 사용자 제스처 문맥에서 호출 (클릭) — 실패 시 오버레이 유지 */
  requestLock(): void {
    const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined
    if (p && typeof p.catch === 'function') p.catch(() => { /* pointerlockerror 가 처리 */ })
  }

  /** E 인벤토리 — 프로그램적 해제 (재진입 쿨다운 없음, §2.9) */
  programmaticExit(): void {
    this.programmaticUnlock = true
    document.exitPointerLock()
  }

  intents(): MoveIntents {
    if (this.injected) {
      return {
        forward: false, back: false, left: false, right: false,
        jump: false, down: false, sprint: false, ...this.injected,
      }
    }
    return {
      forward: this.keys.has('KeyW'),
      back: this.keys.has('KeyS'),
      left: this.keys.has('KeyA'),
      right: this.keys.has('KeyD'),
      jump: this.keys.has('Space'),
      down: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      sprint: this.sprint,
    }
  }

  /** 렌더 프레임에서 소비 (§2.9 — 카메라 회전은 렌더 프레임 적용) */
  consumeLook(): [number, number] {
    const d: [number, number] = [this.lookDx, this.lookDy]
    this.lookDx = 0
    this.lookDy = 0
    return d
  }

  consumeFlyToggle(): boolean {
    const v = this.flyToggleRequested
    this.flyToggleRequested = false
    return v
  }
}

function clamp(v: number, limit: number): number {
  return v > limit ? limit : v < -limit ? -limit : v
}
