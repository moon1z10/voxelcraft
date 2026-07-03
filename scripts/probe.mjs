import { chromium } from 'playwright'
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'] })
const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage()
page.on('pageerror', (e) => console.log('PAGEERR', e))
async function settle() {
  for (let i = 0; i < 5; i++) {
    try {
      await page.waitForFunction(() => window.__voxel !== undefined, null, { timeout: 20000 })
      await page.waitForTimeout(700) // HMR 리로드 흡수
      await page.waitForFunction(() => window.__voxel !== undefined, null, { timeout: 20000 })
      return
    } catch { /* retry */ }
  }
  throw new Error('boot settle 실패')
}
await page.goto('http://localhost:5199/?test=1&seed=12345&fresh=1', { waitUntil: 'load' })
await settle()
const vox = (fn, ...args) => page.evaluate(([f, a]) => window.__voxel[f](...a), [fn, args])
let st = await vox('state')
await vox('waitForChunks', Math.floor(st.x/16), Math.floor(st.z/16), 2)
await vox('tick', 120)
st = await vox('state')
console.log('state:', JSON.stringify(st).slice(0, 300))
const py = Math.floor(st.y), px = Math.floor(st.x), pz = Math.floor(st.z)
for (let dy = 2; dy >= -3; dy--) {
  let row = ''
  for (let dz = 0; dz <= 5; dz++) row += String(await vox('getBlock', px, py + dy, pz + dz)).padStart(4)
  console.log(`y=${py+dy}: (z→)`, row)
}
await vox('setYawPitch', Math.PI, -0.8)
await vox('tick', 2)
console.log('aim:', JSON.stringify(await vox('aim')))
console.log('tryPlace:', JSON.stringify(await vox('tryPlaceNow')))
await vox('setInput', { forward: true }); await vox('tick', 30); await vox('setInput', null)
const st2 = await vox('state')
console.log('after fwd(+Z? yaw π):', st2.x.toFixed(2), st2.y.toFixed(2), st2.z.toFixed(2), 'yaw', st2.yaw.toFixed(2))
await browser.close()
