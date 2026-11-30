// Takes PototoCast screenshots at several viewport sizes using the locally installed
// Microsoft Edge (or Chrome) through playwright-core. Screens are synthetic: a canvas
// "game" stands in for a real screen capture, and it is silent.
//
//   node scripts/screenshots.mjs <output-folder> [base-url]
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { syntheticScreen } from './synthetic-screen.mjs'

const out = process.argv[2] ?? 'docs/screenshots/after'
const base = process.argv[3] ?? 'http://localhost:5173/'
mkdirSync(out, { recursive: true })

const viewports = {
  desktop: { width: 1600, height: 900 },
  laptop: { width: 1280, height: 720 },
  wide: { width: 1900, height: 800 },
  narrow: { width: 820, height: 900 },
  mobile: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
}

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? 'msedge', args: ['--autoplay-policy=no-user-gesture-required'] })
try {
  for (const [name, viewport] of Object.entries(viewports)) {
    const { isMobile, hasTouch, deviceScaleFactor, ...size } = viewport
    const make = async (label) => {
      const context = await browser.newContext({ viewport: size, isMobile, hasTouch, deviceScaleFactor, locale: 'en-US' })
      await context.addInitScript(syntheticScreen, { label })
      await context.addInitScript(() => localStorage.setItem('pototo-onboarded', '1'))
      return context.newPage()
    }
    const landing = await make('MELO')
    await landing.goto(base)
    await landing.waitForTimeout(600)
    await landing.screenshot({ path: join(out, `${name}-landing.png`) })

    const room = `shots${Date.now()}${name}`
    const viewer = await make('VIEWER')
    await viewer.addInitScript((n) => localStorage.setItem('pototo-name', n), 'Ana')
    await viewer.goto(`${base}?room=${room}`)
    await viewer.waitForTimeout(1500)
    await viewer.screenshot({ path: join(out, `${name}-room-waiting.png`) })

    const sharer = await make('MELO')
    await sharer.addInitScript((n) => localStorage.setItem('pototo-name', n), 'Melo')
    await sharer.goto(`${base}?room=${room}`)
    await sharer.waitForTimeout(1500)
    const share = sharer.getByRole('button', { name: /share your screen|compartilhar/i }).first()
    if (await share.isVisible().catch(() => false)) {
      await share.click()
      // 1.1 may ask for quality first; confirm if a start button appears.
      const go = sharer.getByRole('button', { name: /go live|start sharing|entrar ao vivo/i }).first()
      if (await go.isVisible({ timeout: 800 }).catch(() => false)) await go.click()
    }
    await sharer.waitForTimeout(3500)
    await viewer.mouse.move(size.width / 2, size.height / 2)
    await viewer.waitForTimeout(400)
    await viewer.screenshot({ path: join(out, `${name}-room-watching.png`) })
    await sharer.screenshot({ path: join(out, `${name}-room-sharing.png`) })
    if (name === 'laptop' || name === 'mobile') {
      const settings = sharer.getByRole('button', { name: /^settings$/i })
      if (await settings.isVisible().catch(() => false)) {
        await settings.click()
        await sharer.waitForTimeout(400)
        await sharer.screenshot({ path: join(out, `${name}-settings.png`) })
        await sharer.keyboard.press('Escape')
        await sharer.getByRole('button', { name: /connection details/i }).first().click()
        await sharer.waitForTimeout(2500)
        await sharer.screenshot({ path: join(out, `${name}-details.png`) })
        await sharer.keyboard.press('Escape')
      }
    }
    if (name === 'laptop') {
      const pt = await browser.newContext({ viewport: size, locale: 'pt-BR' })
      const ptPage = await pt.newPage()
      await ptPage.goto(base)
      await ptPage.waitForTimeout(500)
      await ptPage.screenshot({ path: join(out, `${name}-landing-pt-BR.png`) })
      await ptPage.goto(`${base}?room=bad<link>`)
      await ptPage.waitForTimeout(400)
      await ptPage.screenshot({ path: join(out, `${name}-invalid-link-pt-BR.png`) })
      await pt.close()
    }
    for (const page of [landing, viewer, sharer]) await page.context().close()
    console.log('captured', name)
  }
} finally {
  await browser.close()
}
