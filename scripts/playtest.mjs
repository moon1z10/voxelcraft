// 브라우저 플레이테스트 드라이버 (Playwright) — 목표 플로우 (a)~(e) + 결정성 + export/import
// 사용: node scripts/playtest.mjs [--headed]

import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'

const BASE = process.env.BASE_URL ?? 'http://localhost:5199'
const headed = process.argv.includes('--headed')
const shotDir = 'scratch/shots'
mkdirSync(shotDir, { recursive: true })

const results = []
function report(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

const browser = await chromium.launch({
  headless: !headed,
  args: ['--enable-unsafe-swiftshader'],
})
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
const page = await ctx.newPage()
const consoleErrors = []
page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()) })
page.on('pageerror', (err) => consoleErrors.push(String(err)))

async function boot(query) {
  await page.goto(`${BASE}/?${query}`, { waitUntil: 'load' })
  // dev 서버 HMR 리로드 흡수
  for (let i = 0; i < 5; i++) {
    try {
      await page.waitForFunction(() => window.__voxel !== undefined, null, { timeout: 20000 })
      await page.waitForTimeout(500)
      await page.waitForFunction(() => window.__voxel !== undefined, null, { timeout: 20000 })
      return
    } catch { /* retry */ }
  }
  throw new Error('부팅 실패')
}

const vox = (fn, ...args) => page.evaluate(([f, a]) => window.__voxel[f](...a), [fn, args])
const state = () => vox('state')

/** 점프 정점에서 발밑 설치 (MC 필러 점프) — 지형 무관 상호작용 경로 */
async function pillarPlace() {
  await vox('setYawPitch', 0, -1.55) // 수직 아래
  const before = await state()
  const cell = [Math.floor(before.x), Math.floor(before.y), Math.floor(before.z)]
  await vox('setInput', { jump: true })
  await vox('tick', 9) // 상승 (~0.6블록)
  await vox('doPlace')
  await vox('tick', 2)
  await vox('setInput', null)
  await vox('tick', 60) // 착지
  return cell // 설치 기대 셀 = 점프 전 발 위치
}

try {
  // ---- 부트 스모크 ----
  await boot('test=1&seed=12345&fresh=1')
  const hasGL = await page.evaluate(() => {
    const c = document.getElementById('game')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  })
  report('부트: WebGL 컨텍스트', hasGL)

  let st = await state()
  const scx = Math.floor(st.x / 16), scz = Math.floor(st.z / 16)
  await vox('waitForChunks', scx, scz, 2)
  report('부트: 스폰 반경 청크 생성+메시', true, `loaded=${(await state()).loaded}`)
  const h1 = await vox('hashChunk', scx, scz)

  // ---- 플로우 (a): 스폰 후 이동·점프·충돌 ----
  await vox('tick', 120)
  st = await state()
  report('(a) 스폰 착지 — 물리 동결 해제 + onGround', !st.frozen && st.onGround, `y=${st.y.toFixed(2)}`)
  const start = [st.x, st.z]
  await vox('setYawPitch', Math.PI, 0)
  await vox('setInput', { forward: true, jump: true }) // 경사 지형은 점프로 오름
  await vox('tick', 150)
  await vox('setInput', null)
  await vox('tick', 60)
  st = await state()
  const moved = Math.hypot(st.x - start[0], st.z - start[1])
  report('(a) 전진 이동 (2.5초)', moved > 3, `${moved.toFixed(1)} 블록`)
  const yBase = st.y
  await vox('setInput', { jump: true })
  await vox('tick', 10)
  await vox('setInput', null)
  let apex = yBase
  for (let i = 0; i < 8; i++) {
    await vox('tick', 4)
    apex = Math.max(apex, (await state()).y)
  }
  await vox('tick', 60)
  st = await state()
  report('(a) 점프 높이 + 재착지', apex - yBase > 0.9 && st.y < apex, `apex +${(apex - yBase).toFixed(2)}`)
  report('(a) 충돌 — 관통 없음', st.y > 1 && st.onGround, `y=${st.y.toFixed(1)}`)

  // ---- 플로우 (b): 블록 놓기 → 부수기 (필러 점프) ----
  st = await state()
  const chunkKey = [Math.floor(st.x / 16), Math.floor(st.z / 16)]
  const mv0 = await vox('getMeshVersion', ...chunkKey)
  const cell = await pillarPlace()
  const placedId = await vox('getBlock', ...cell)
  st = await state()
  report('(b) 필러 설치 (잔디, 발밑)', placedId === 1, `cell=${cell} id=${placedId}`)
  report('(b) 설치 블록 위 착지', Math.abs(st.y - (cell[1] + 1)) < 0.01, `y=${st.y.toFixed(2)}`)
  // 파괴: 발밑 블록 조준
  await vox('setYawPitch', 0, -1.55)
  await vox('doBreak')
  await vox('tick', 3)
  const afterBreak = await vox('getBlock', ...cell)
  await vox('tick', 40)
  st = await state()
  report('(b) 파괴 — 발밑 블록 제거 + 낙하', afterBreak === 0 && Math.abs(st.y - cell[1]) < 0.01, `id=${afterBreak} y=${st.y.toFixed(2)}`)
  const mv1 = await vox('getMeshVersion', ...chunkKey)
  report('(b) 편집 시 meshRevision 증가', mv1 > mv0, `${mv0} → ${mv1}`)

  // ---- 플로우 (c): 핫바 전환 후 설치 ----
  await vox('selectSlot', 2)
  st = await state()
  report('(c) 핫바 선택 전환 (3번 칸 = 돌)', st.selected === 2 && st.hotbar[2] === 3)
  const cell2 = await pillarPlace()
  const placedId2 = await vox('getBlock', ...cell2)
  report('(c) 전환된 블록(돌)으로 설치', placedId2 === 3, `cell=${cell2} id=${placedId2}`)
  await vox('setYawPitch', 0, -1.55)
  await vox('doBreak')
  await vox('tick', 40)

  // ---- 플로우 (e): 낮/밤 ----
  await vox('setTime', 0.5)
  await page.waitForTimeout(150)
  const noon = await state()
  await page.screenshot({ path: `${shotDir}/noon.png` })
  await vox('setTime', 0.0)
  await page.waitForTimeout(150)
  const midnight = await state()
  await page.screenshot({ path: `${shotDir}/midnight.png` })
  await vox('setTime', 0.75)
  await page.waitForTimeout(150)
  await page.screenshot({ path: `${shotDir}/dusk.png` })
  report('(e) 낮/밤 — 정오 광량 1.0 / 자정 0.25', Math.abs(noon.light - 1) < 0.02 && Math.abs(midnight.light - 0.25) < 0.02,
    `noon=${noon.light.toFixed(2)} midnight=${midnight.light.toFixed(2)}`)

  // ---- 플로우 (d): 저장 → 새로고침 → 유지 ----
  st = await state()
  const marker = [Math.floor(st.x) + 3, 100, Math.floor(st.z) + 3]
  await vox('setBlock', ...marker, 12) // 벽돌 마커
  await vox('flushSave')
  await boot('test=1') // 저장본으로 리로드
  const s2 = await state()
  report('(d) 리로드 후 시드 유지', s2.seed === 12345, `seed=${s2.seed}`)
  await vox('waitForChunks', Math.floor(s2.x / 16), Math.floor(s2.z / 16), 1)
  const markerAfter = await vox('getBlock', ...marker)
  report('(d) 리로드 후 편집 보존', markerAfter === 12, `id=${markerAfter}`)
  report('(d) 시간·위치 복원', s2.timeTicks > 0 && Math.abs(s2.x - st.x) < 0.5, `timeTicks=${s2.timeTicks}`)

  // ---- export/import 왕복 ----
  const bytes = await vox('exportBytes')
  report('export 생성', bytes.length > 50, `${bytes.length} bytes (gzip)`)
  await vox('setBlock', ...marker, 0)
  await vox('flushSave')
  await page.evaluate((b) => window.__voxel.importBytes(b), bytes)
  await boot('test=1')
  await vox('waitForChunks', Math.floor((await state()).x / 16), Math.floor((await state()).z / 16), 1)
  const restored = await vox('getBlock', ...marker)
  report('import 후 복원 (제거했던 마커 되살아남)', restored === 12, `id=${restored}`)

  // ---- 결정성 ----
  await boot('test=1&seed=12345&fresh=1')
  const s3 = await state()
  await vox('waitForChunks', Math.floor(s3.x / 16), Math.floor(s3.z / 16), 0)
  const h2 = await vox('hashChunk', Math.floor(s3.x / 16), Math.floor(s3.z / 16))
  report('결정성: 같은 시드 → 같은 스폰 청크 해시', h2 === h1 && h1 !== null, `${h1}`)

  // ---- 전경 스크린샷 (육안 검증용) ----
  await vox('setTime', 0.45)
  const sc = await state()
  await vox('teleport', sc.x, 85, sc.z)
  await vox('tick', 5)
  await vox('setYawPitch', Math.PI * 0.85, -0.25)
  await vox('awaitChunksIdle')
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${shotDir}/final.png` })
} catch (err) {
  report('실행 중 예외', false, String(err))
}

const errFiltered = consoleErrors.filter((e) => !e.includes('favicon'))
report('콘솔 에러 0', errFiltered.length === 0, errFiltered.slice(0, 3).join(' | '))

await browser.close()
const fails = results.filter((r) => !r.ok)
console.log(`\n===== ${results.length - fails.length}/${results.length} PASS =====`)
process.exit(fails.length > 0 ? 1 : 0)
