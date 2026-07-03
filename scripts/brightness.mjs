import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
const browser = await chromium.launch({ headless: true })
const page = await (await browser.newContext()).newPage()
for (const name of ['noon', 'midnight', 'dusk']) {
  const b64 = readFileSync(`scratch/shots/${name}.png`).toString('base64')
  const avg = await page.evaluate(async (b64) => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + b64
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width; c.height = img.height
    const ctx = c.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const d = ctx.getImageData(0, 0, c.width, c.height).data
    let sum = 0
    for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i+1] + d[i+2]) / 3
    return (sum / (d.length / 4)).toFixed(1)
  }, b64)
  console.log(name, 'avg brightness:', avg)
}
await browser.close()
