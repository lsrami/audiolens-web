/**
 * 浏览器冒烟：真实 Chromium 打开 viewer 页，断言 AudioLens 渲染成功。
 * 前置：serve.mjs 已在 8765 端口跑测试 wav。
 */
import { chromium } from 'playwright-core'

const url = process.argv[2] || 'http://127.0.0.1:8765/#file=%2Fdata04%2Flily%2Fcorpus%2F11langs%2Fzh%2FG1001_S0001.wav_16k.wav'
const exe = '/root/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell'

const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
const errors = []
page.on('pageerror', e => errors.push(String(e)))
await page.goto(url, { waitUntil: 'load' })
await page.waitForTimeout(6000)

const facts = await page.evaluate(() => {
  const canvases = [...document.querySelectorAll('canvas')]
  const nonBlank = canvases.filter(c => {
    try {
      const ctx = c.getContext('2d')
      if (!ctx || c.width === 0) return false
      const d = ctx.getImageData(0, 0, Math.min(c.width, 400), Math.min(c.height, 200)).data
      return d.some(v => v !== 0)
    } catch { return false }
  })
  const meta = document.querySelector('#fileMeta')
  return {
    title: document.title,
    canvasCount: canvases.length,
    nonBlankCanvas: nonBlank.length,
    fileMeta: meta ? meta.textContent.slice(0, 120) : null,
    bodyText: document.body.innerText.slice(0, 200),
  }
})
console.log(JSON.stringify(facts, null, 2))
console.log('pageerrors:', errors.length ? errors : 'none')
await page.screenshot({ path: '/tmp/audiolens-smoke.png' })
await browser.close()
if (facts.canvasCount === 0 || facts.nonBlankCanvas === 0) {
  console.error('SMOKE FAIL: no rendered canvas')
  process.exit(1)
}
console.log('SMOKE PASS')
