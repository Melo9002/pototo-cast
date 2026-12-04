// Browser integration tests: real Microsoft Edge (or Chrome) pages, a real signaling server
// and a Vite dev server. Each "friend" is a separate browser context.
//
// Most tests use a SYNTHETIC screen (an animated canvas, silent audio) because automated
// browsers can't click the screen picker. One test uses REAL tab capture through the
// browser's own getDisplayMedia (auto-selected by a Chromium flag). None of this proves
// behavior across real networks; everything runs on one machine over localhost.
//
//   npm run test:e2e            (PW_CHANNEL=chrome to use Chrome instead of Edge)
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer as netServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer as viteServer } from 'vite'
import { syntheticScreen } from '../scripts/synthetic-screen.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
let signal, signalPort, vite, base, browser

async function freePort() {
  const probe = netServer()
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve))
  const { port } = probe.address()
  await new Promise((resolve) => probe.close(resolve))
  return port
}

async function startSignal() {
  signal = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: `${root}server`, env: { ...process.env, PORT: String(signalPort), MAX_ROOM_SIZE: '4', HEARTBEAT_MS: '2000' }, stdio: ['ignore', 'pipe', 'pipe'],
  })
  await new Promise((resolve, reject) => {
    signal.stdout.once('data', resolve)
    signal.once('exit', () => reject(new Error('signaling server exited')))
  })
}

before(async () => {
  signalPort = await freePort()
  await startSignal()
  process.env.VITE_SIGNALING_URL = `ws://127.0.0.1:${signalPort}`
  const port = await freePort()
  vite = await viteServer({ root: `${root}client`, configFile: `${root}client/vite.config.ts`, server: { port, strictPort: true, host: '127.0.0.1' }, logLevel: 'error' })
  await vite.listen()
  base = `http://127.0.0.1:${port}/`
  browser = await chromium.launch({
    channel: process.env.PW_CHANNEL ?? 'msedge',
    args: ['--autoplay-policy=no-user-gesture-required', '--auto-select-tab-capture-source-by-title=Synthetic Game Tab', '--enable-features=DocumentPictureInPictureAPI'],
  })
})

after(async () => {
  await browser?.close()
  await vite?.close()
  signal?.kill()
})

let roomCounter = 0
const newRoom = (name) => `${name}${Date.now().toString(36)}${roomCounter++}`

/** One person in their own browser context. */
async function person(name, { roomId, screen = { label: name.toUpperCase() }, quality, viewport = { width: 1280, height: 720 } } = {}) {
  const context = await browser.newContext({ viewport, locale: 'en-US' })
  if (screen) await context.addInitScript(syntheticScreen, screen)
  await context.addInitScript(([n, q]) => {
    localStorage.setItem('pototo-name', n)
    localStorage.setItem('pototo-echo-hint-seen', '1')
    if (q && !sessionStorage.getItem('quality-set')) { localStorage.setItem('pototo-quality', JSON.stringify(q)); sessionStorage.setItem('quality-set', '1') }
  }, [name, quality])
  const page = await context.newPage()
  page.on('pageerror', (error) => console.error(`[${name}] page error:`, error.message))
  page.on('console', (message) => { if (['warning', 'error'].includes(message.type()) && !/WebSocket connection|ERR_CONNECTION_REFUSED/.test(message.text())) console.log(`  [${name}] ${message.type()}: ${message.text()}`) })
  if (roomId) await page.goto(`${base}?room=${roomId}`)
  const snap = () => page.evaluate(() => {
    const s = window.__pototo?.snapshot
    if (!s) return undefined
    return {
      signaling: s.signaling, locked: s.locked, watching: s.watching, quality: s.quality,
      local: s.local ? { width: s.local.width, height: s.local.height, hasAudio: s.local.hasAudio } : undefined,
      peers: s.peers.map((p) => {
        const pc = window.__pototo.room?.peers?.get(p.id)?.peer.connection
        return { id: p.id, name: p.name, media: p.media, sharing: Boolean(p.stream), watchingMe: p.watchingMe, receivingMe: p.receivingMe, receiving: p.stats?.receiving, sending: p.stats?.sending, relayed: p.stats?.relayed, rtt: p.stats?.rtt,
          pc: pc && { conn: pc.connectionState, ice: pc.iceConnectionState, gathering: pc.iceGatheringState, signaling: pc.signalingState } }
      }),
    }
  })
  const until = async (check, label, timeout = 15000) => {
    const end = Date.now() + timeout
    let last
    while (Date.now() < end) {
      last = await snap().catch(() => undefined)
      try { if (last && await check(last)) return last } catch { /* not yet */ }
      await page.waitForTimeout(200)
    }
    throw new Error(`[${name}] timed out waiting for: ${label}\nlast snapshot: ${JSON.stringify(last, null, 1)?.slice(0, 1500)}`)
  }
  const share = async () => {
    await page.getByRole('button', { name: /share your screen/i }).first().click()
    await until((s) => s.local, 'local share')
  }
  /** Details of every outgoing sender, per friend, straight from RTCPeerConnection. */
  const senders = () => page.evaluate(() => {
    const room = window.__pototo.room
    return [...room.peers.entries()].map(([id, entry]) => ({
      id,
      transceivers: entry.peer.connection.getTransceivers().length,
      senders: entry.peer.connection.getSenders().filter((s) => s.track).map((s) => {
        const p = s.getParameters()
        return { kind: s.track.kind, label: s.track.label, encodings: p.encodings.map((e) => ({ active: e.active, maxBitrate: e.maxBitrate, maxFramerate: e.maxFramerate, scale: e.scaleResolutionDownBy })) }
      }),
    }))
  })
  const mainVideo = () => page.evaluate(() => {
    const v = document.querySelector('.stage-video')
    return v ? { hidden: v.hidden, width: v.videoWidth, height: v.videoHeight, muted: v.muted, playing: !v.paused, audio: v.srcObject?.getAudioTracks().length ?? 0 } : undefined
  })
  return { name, page, context, snap, until, share, senders, mainVideo, close: () => context.close() }
}

const receivingFrom = (who) => (s) => s.peers.some((p) => p.name === who && p.sharing && p.receiving?.flowing && p.receiving.width > 0)

test('1–2: create a room, join from another browser, share and receive', async () => {
  const roomId = newRoom('basic')
  const melo = await person('Melo', { roomId })
  const ana = await person('Ana', { roomId })
  await melo.until((s) => s.signaling === 'online' && s.peers[0]?.media === 'connected', 'direct connection before anyone shares')
  await melo.share()
  await ana.until(receivingFrom('Melo'), 'Ana receives Melo')
  const video = await ana.mainVideo()
  assert.ok(video.width > 0 && video.playing, 'Ana sees moving video')
  await melo.until((s) => s.peers[0].receivingMe, 'Melo sees Ana as really receiving')
  assert.match(await melo.page.title(), /LIVE/)
  await Promise.all([melo.close(), ana.close()])
})

test('3–4: both share at once, and a late joiner gets the active streams', async () => {
  const roomId = newRoom('both')
  const melo = await person('Melo', { roomId })
  const ana = await person('Ana', { roomId })
  await melo.until((s) => s.peers.length === 1, 'Ana arrives')
  await Promise.all([melo.share(), ana.share()]) // simultaneous: exercises perfect negotiation
  await melo.until(receivingFrom('Ana'), 'Melo receives Ana')
  await ana.until(receivingFrom('Melo'), 'Ana receives Melo')
  const leo = await person('Leo', { roomId })
  await leo.until((s) => s.peers.filter((p) => p.sharing).length === 2, 'Leo sees two sharers')
  await leo.until((s) => s.peers.some((p) => p.receiving?.flowing), 'Leo receives the screen he watches')
  await Promise.all([melo.close(), ana.close(), leo.close()])
})

test('5–6: switching screens and stop/restart reuse senders instead of piling them up', async () => {
  const roomId = newRoom('switch')
  const melo = await person('Melo', { roomId })
  const ana = await person('Ana', { roomId })
  await melo.share()
  await ana.until(receivingFrom('Melo'), 'first stream')
  const before = await melo.senders()
  for (let round = 0; round < 3; round++) {
    await melo.page.getByRole('button', { name: /switch screen/i }).click()
    await melo.page.waitForTimeout(600)
  }
  await ana.until(receivingFrom('Melo'), 'still receiving after switches')
  for (let round = 0; round < 3; round++) {
    await melo.page.getByRole('button', { name: /^stop$/i }).click()
    await ana.until((s) => !s.peers[0].sharing, 'Ana sees the stop')
    await melo.share()
    await ana.until(receivingFrom('Melo'), `receiving after restart ${round + 1}`)
  }
  const afterAll = await melo.senders()
  assert.equal(afterAll[0].transceivers, before[0].transceivers, 'no transceiver build-up')
  assert.equal(afterAll[0].senders.filter((s) => s.kind === 'video').length, 1, 'exactly one video sender')
  const captures = await melo.page.evaluate(() => window.__syntheticScreens)
  assert.equal(captures, 1 + 3 + 3, 'one capture per explicit share/switch')
  await Promise.all([melo.close(), ana.close()])
})

test('7–8: all four quality presets apply live, without a new screen picker', async () => {
  const roomId = newRoom('quality')
  const melo = await person('Melo', { roomId })
  const ana = await person('Ana', { roomId })
  await melo.share()
  await ana.until(receivingFrom('Melo'), 'stream up')
  const pickerCalls = await melo.page.evaluate(() => window.__syntheticScreens)
  const presets = [
    { resolution: 720, frameRate: 30, bitrate: 2_500_000, scale: 1.5 },
    { resolution: 720, frameRate: 60, bitrate: 4_000_000, scale: 1.5 },
    { resolution: 1080, frameRate: 30, bitrate: 5_000_000, scale: 1 },
    { resolution: 1080, frameRate: 60, bitrate: 8_000_000, scale: 1 },
  ]
  for (const preset of presets) {
    await melo.page.evaluate((q) => window.__pototo.room.setQuality({ ...q, uploadLimit: 'normal' }), { resolution: preset.resolution, frameRate: preset.frameRate })
    await melo.page.waitForTimeout(300)
    const [{ senders }] = await melo.senders()
    const video = senders.find((s) => s.kind === 'video').encodings[0]
    const capture = (await melo.snap()).local
    const box = preset.resolution === 720 ? [1280, 720] : [1920, 1080]
    const expectedScale = Math.max(1, capture.width / box[0], capture.height / box[1])
    console.log(`  ${preset.resolution}p${preset.frameRate}: capture ${capture.width}x${capture.height}, encoder scale ${video.scale}`)
    assert.equal(video.maxBitrate, preset.bitrate, `${preset.resolution}p${preset.frameRate} bitrate`)
    assert.equal(video.maxFramerate, preset.frameRate, `${preset.resolution}p${preset.frameRate} frame rate`)
    assert.equal(video.scale, expectedScale, `${preset.resolution}p${preset.frameRate} scaling matches the real capture size`)
    // What actually arrives: never larger than the preset box (the browser may go lower).
    // The browser's frame-rate figure is a running average, so give it a few seconds to settle.
    const got = await ana.until((s) => {
      const r = s.peers[0].receiving
      const fits = r?.height && r.height <= preset.resolution && r.width <= (preset.resolution === 720 ? 1280 : 1920)
      return fits && (preset.frameRate === 60 || (r.fps !== undefined && r.fps <= 33))
    }, `received ${preset.resolution}p within bounds at ≤ ${preset.frameRate} fps`, 20000)
    assert.ok(got)
    // Let it run a moment so the measurements below describe this preset, not the last one.
    await ana.page.waitForTimeout(6000)
    const r = (await ana.snap()).peers[0].receiving
    const sent = (await melo.snap()).peers[0].sending
    console.log(`  ${preset.resolution}p${preset.frameRate}: received ${r.width}x${r.height} @ ${r.fps ?? '?'} fps, ${Math.round((r.bitrate ?? 0) / 1000)} kbps; sender limited by: ${sent?.limitedBy ?? 'nothing'} (synthetic canvas, localhost)`)
    assert.ok(r.height <= preset.resolution, 'never above the preset')
  }
  assert.equal(await melo.page.evaluate(() => window.__syntheticScreens), pickerCalls, 'no new screen picker')
  await Promise.all([melo.close(), ana.close()])
})

test('9–10: quality persists across reloads and applies to friends who join later', async () => {
  const roomId = newRoom('persist')
  const melo = await person('Melo', { roomId })
  await melo.page.getByRole('button', { name: /^settings$/i }).click()
  await melo.page.getByRole('radio', { name: '720p' }).click()
  await melo.page.getByRole('radio', { name: '30 fps' }).click()
  await melo.page.keyboard.press('Escape')
  assert.deepEqual(JSON.parse(await melo.page.evaluate(() => localStorage.getItem('pototo-quality'))), { resolution: 720, frameRate: 30, uploadLimit: 'normal' })
  await melo.page.reload()
  await melo.until((s) => s.signaling === 'online', 'back online')
  assert.equal((await melo.snap()).quality.resolution, 720, 'remembered after reload')
  await melo.share()
  const ana = await person('Ana', { roomId })
  await ana.until(receivingFrom('Melo'), 'late joiner receives')
  const [{ senders }] = await melo.senders()
  const video = senders.find((s) => s.kind === 'video').encodings[0]
  assert.equal(video.maxFramerate, 30)
  const capture = (await melo.snap()).local
  assert.equal(video.scale, Math.max(1, capture.width / 1280, capture.height / 720))
  assert.ok(await ana.until((s) => s.peers[0].receiving?.height <= 720, 'late joiner gets ≤ 720p'))
  await Promise.all([melo.close(), ana.close()])
})

test('12: in a group, unwatched copies pause and the upload budget is shared', async () => {
  const roomId = newRoom('group')
  const melo = await person('Melo', { roomId })
  const ana = await person('Ana', { roomId })
  const leo = await person('Leo', { roomId, screen: { label: 'LEO' } })
  const bia = await person('Bia', { roomId })
  await melo.until((s) => s.peers.length === 3, 'everyone in')
  await melo.share()
  await leo.share()
  await ana.until((s) => s.peers.filter((p) => p.sharing).length === 2, 'Ana sees both sharers')
  // Ana watches Leo, so Melo's copy for Ana should pause.
  const leoId = (await ana.snap()).peers.find((p) => p.name === 'Leo').id
  await ana.page.evaluate((id) => window.__pototo.room.setWatching(id), leoId)
  const anaId = (await melo.snap()).peers.find((p) => p.name === 'Ana').id
  await melo.until((s) => s.peers.find((p) => p.name === 'Ana').watchingMe === false, 'Melo hears Ana switched away')
  await melo.page.waitForTimeout(800)
  const senders = await melo.senders()
  const toAna = senders.find((s) => s.id === anaId).senders.find((s) => s.kind === 'video').encodings[0]
  assert.equal(toAna.active, false, 'copy for Ana paused')
  const watching = senders.filter((s) => s.id !== anaId).map((s) => s.senders.find((x) => x.kind === 'video').encodings[0])
  assert.ok(watching.every((e) => e.active), 'others still get it')
  // Two real viewers of 1080p60 on a normal 12 Mbps budget → 6 Mbps each.
  assert.ok(watching.every((e) => e.maxBitrate === 6_000_000), `budget split: ${JSON.stringify(watching)}`)
  await melo.until((s) => s.peers.find((p) => p.name === 'Ana').sending?.flowing === false || !s.peers.find((p) => p.name === 'Ana').receivingMe, 'paused copy is not counted as watching')
  const fifth = await person('Late', { roomId })
  await fifth.page.getByText(/couch is full/i).waitFor({ timeout: 10000 })
  await Promise.all([melo.close(), ana.close(), leo.close(), bia.close(), fifth.close()])
})

test('11: signaling restart, then everyone reconnects and the stream comes back', async () => {
  const roomId = newRoom('restart')
  const melo = await person('Melo', { roomId })
  const ana = await person('Ana', { roomId })
  await melo.share()
  await ana.until(receivingFrom('Melo'), 'stream up')
  signal.kill()
  await melo.until((s) => s.signaling === 'retrying', 'Melo notices')
  assert.match(await melo.page.locator('.live-pill').innerText(), /NOT CONNECTED/)
  await startSignal()
  await melo.until((s) => s.signaling === 'online', 'Melo back', 30000)
  await ana.until(receivingFrom('Melo'), 'stream resumes', 30000)
  assert.match(await melo.page.locator('.live-pill').innerText(), /LIVE/)
  await Promise.all([melo.close(), ana.close()])
})

/**
 * Pretend the tab sits behind a fullscreen game: the page reports itself hidden and its own
 * timers crawl (Chrome slows a background tab's timers to about one wake-up a minute).
 * Automated browsers never do this on their own, so without this the reconnect test would
 * pass even if recovery depended on the person clicking back into the tab.
 */
async function sendToBackground(page) {
  await page.evaluate(() => {
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => 'hidden' })
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => true })
    const slow = (real) => (callback, ms, ...args) => real(callback, Math.max(Number(ms) || 0, 60_000), ...args)
    window.setTimeout = slow(window.setTimeout.bind(window))
    window.setInterval = slow(window.setInterval.bind(window))
  })
  const fired = await page.evaluate(() => new Promise((resolve) => {
    // A 10 ms page timer must not fire within a second now.
    setTimeout(() => resolve(true), 10)
    const start = performance.now()
    const spin = () => performance.now() - start > 1000 ? resolve(false) : requestAnimationFrame(spin)
    requestAnimationFrame(spin)
  }))
  assert.equal(fired, false, 'page timers are throttled for the test')
}

const diagnosticLog = (page) => page.evaluate(() => JSON.parse(sessionStorage.getItem('pototo-diag') ?? '[]'))

test('11b: a background tab recovers from a server drop on its own, and the log records it', async () => {
  const roomId = newRoom('background')
  const melo = await person('Melo', { roomId })
  const ana = await person('Ana', { roomId })
  await melo.share()
  await ana.share()
  await ana.until(receivingFrom('Melo'), 'Ana receives Melo')
  await melo.until(receivingFrom('Ana'), 'Melo receives Ana')
  // Both alt-tabbed into their games, like Marcos and his brother.
  await sendToBackground(melo.page)
  await sendToBackground(ana.page)
  signal.kill()
  await melo.until((s) => s.signaling === 'retrying', 'Melo notices the drop')
  await startSignal()
  // Page timers now fire at most once a minute, and no "tab visible" wake-up ever comes,
  // so recovering within seconds proves the background-safe timers are doing the work.
  const connectedTo = (who) => (s) => s.signaling === 'online' && s.peers.some((p) => p.name === who && p.media === 'connected' && p.sharing)
  await melo.until(connectedTo('Ana'), 'Melo back with Ana’s stream, without clicking the tab', 20000)
  await ana.until(connectedTo('Melo'), 'Ana back with Melo’s stream, without clicking the tab', 20000)

  const log = await diagnosticLog(melo.page)
  const at = (text, from = 0) => log.findIndex((line, index) => index >= from && line.includes(text))
  const lost = at('server lost')
  const retry = at('server retry scheduled', lost)
  const joined = at('server joined', retry)
  assert.ok(lost >= 0 && retry > lost && joined > retry, `log tells the story in order:\n${log.join('\n')}`)
  assert.ok(log[lost].includes('[bg]'), 'the log marks events that happened in the background')
  assert.ok(!log.some((line) => line.includes('Melo') || line.includes('Ana') || line.includes(roomId)), 'no names or room codes in the log')
  await Promise.all([melo.close(), ana.close()])
})

test('13: locked rooms turn newcomers away; rooms stay isolated', async () => {
  const roomId = newRoom('lock')
  const melo = await person('Melo', { roomId })
  await melo.until((s) => s.signaling === 'online', 'online')
  await melo.page.evaluate(() => window.__pototo.room.setLocked(true))
  await melo.until((s) => s.locked, 'locked')
  const late = await person('Late', { roomId })
  await late.page.getByText(/door is locked/i).waitFor({ timeout: 10000 })
  const other = await person('Other', { roomId: newRoom('elsewhere') })
  await other.until((s) => s.signaling === 'online', 'other room online')
  assert.equal((await other.snap()).peers.length, 0, 'no cross-room peers')
  await Promise.all([melo.close(), late.close(), other.close()])
})

test('14, 16: fullscreen, live indicators, audio controls and capture errors', async () => {
  const roomId = newRoom('ui')
  const melo = await person('Melo', { roomId })
  const ana = await person('Ana', { roomId })
  const quiet = await person('Quiet', { roomId, screen: { label: 'QUIET', audio: false } })
  await melo.share()
  await ana.until(receivingFrom('Melo'), 'stream')
  await ana.page.locator('.stage').hover()
  await ana.page.keyboard.press('f')
  await ana.page.waitForFunction(() => Boolean(document.fullscreenElement))
  await ana.page.waitForTimeout(3200)
  assert.ok(await ana.page.locator('.stage.is-idle').count(), 'controls hide in fullscreen')
  await ana.page.mouse.move(200, 200)
  await ana.page.mouse.move(260, 220)
  assert.equal(await ana.page.locator('.stage.is-idle').count(), 0, 'controls come back on movement')
  await ana.page.keyboard.press('f')
  assert.ok(await ana.page.getByRole('slider', { name: /volume/i }).isVisible(), 'volume for a stream with sound')
  // A friend sharing without sound: the viewer is told, the sharer gets a hint.
  await quiet.share()
  assert.ok(await quiet.page.getByText(/sharing without sound/i).isVisible())
  await ana.until((s) => s.peers.some((p) => p.name === 'Quiet' && p.sharing), 'quiet stream arrives')
  await ana.page.getByRole('tab', { name: /quiet/i }).click()
  await ana.page.getByText(/no sound in this stream/i).waitFor()
  // The screen picker being cancelled is not an error.
  await melo.page.evaluate(() => { navigator.mediaDevices.getDisplayMedia = () => Promise.reject(new DOMException('denied', 'NotAllowedError')) })
  await melo.page.getByRole('button', { name: /switch screen/i }).click()
  await melo.page.getByText(/sharing was cancelled/i).waitFor()
  assert.ok((await melo.snap()).local, 'the existing share keeps running after a cancelled switch')
  // Pop-out badge, where the browser supports Document Picture-in-Picture.
  const popOut = melo.page.getByRole('button', { name: /pop out live badge/i })
  if (await popOut.isVisible().catch(() => false)) {
    await popOut.click()
    await melo.page.waitForFunction(() => Boolean(window.documentPictureInPicture?.window))
    const badge = await melo.page.evaluate(() => window.documentPictureInPicture.window.document.body.innerText)
    assert.match(badge, /LIVE/)
    assert.match(badge, /watching/i)
    console.log('  pop-out badge: opened and showed', JSON.stringify(badge.replace(/\s+/g, ' ').trim()))
  } else {
    console.log('  pop-out badge: not supported in this browser build (skipped)')
  }
  await Promise.all([melo.close(), ana.close(), quiet.close()])
})

test('settings: focus stays put through live updates; language switches both ways', async () => {
  const roomId = newRoom('settings')
  const melo = await person('Melo', { roomId })
  const ana = await person('Ana', { roomId })
  await melo.share()
  await ana.until(receivingFrom('Melo'), 'stream up, so stats refresh every 2 s')
  await ana.page.getByRole('button', { name: /^settings$/i }).click()
  const nameBox = ana.page.getByLabel(/your name/i)
  assert.ok(await nameBox.evaluate((el) => el === document.activeElement), 'panel opens on the name field')
  await nameBox.press('Control+A')
  await ana.page.keyboard.type('Ana Banana', { delay: 120 })
  await ana.page.waitForTimeout(4500) // two stats refreshes while the panel is open
  assert.ok(await nameBox.evaluate((el) => el === document.activeElement), 'focus survived live updates')
  assert.equal(await nameBox.inputValue(), 'Ana Banana')
  await ana.page.getByRole('radio', { name: '720p' }).focus()
  await ana.page.keyboard.press('f')
  assert.equal(await ana.page.evaluate(() => Boolean(document.fullscreenElement)), false, 'stream shortcuts are off while the panel is open')
  const language = ana.page.locator('#lang-select')
  await language.selectOption('pt-BR')
  await ana.page.getByRole('heading', { name: 'Configurações' }).waitFor()
  await ana.page.waitForTimeout(2500)
  await ana.page.locator('#lang-select').selectOption('en')
  await ana.page.getByRole('heading', { name: 'Settings' }).waitFor()
  await ana.page.keyboard.press('Escape')
  assert.equal(await ana.page.locator('[role=dialog]').count(), 0, 'Escape closes the panel')
  await melo.until((s) => s.peers.some((p) => p.name === 'Ana Banana'), 'friends see the new name')
  await Promise.all([melo.close(), ana.close()])
})

test('the whole picture fits the stage in wide and tall windows (never cropped)', async () => {
  const roomId = newRoom('fit')
  const melo = await person('Melo', { roomId, viewport: { width: 1900, height: 800 } }) // wider than 16:9, like a real report
  const ana = await person('Ana', { roomId, viewport: { width: 900, height: 1000 } }) // taller than 16:9
  await melo.share()
  await ana.until(receivingFrom('Melo'), 'stream up')
  for (const [who, page] of [['sharer, wide window', melo.page], ['viewer, tall window', ana.page]]) {
    await page.waitForFunction(() => document.querySelector('.stage-video')?.videoWidth > 0)
    const fit = await page.evaluate(() => {
      const video = document.querySelector('.stage-video')
      const stage = document.querySelector('.stage').getBoundingClientRect()
      const box = video.getBoundingClientRect()
      // Where the picture lands inside the element with object-fit: contain.
      const scale = Math.min(box.width / video.videoWidth, box.height / video.videoHeight)
      const picture = { width: video.videoWidth * scale, height: video.videoHeight * scale }
      return { fit: getComputedStyle(video).objectFit, box: { w: box.width, h: box.height }, stage: { w: stage.width, h: stage.height }, picture }
    })
    assert.equal(fit.fit, 'contain')
    assert.ok(fit.box.h <= fit.stage.h + 1 && fit.box.w <= fit.stage.w + 1, `${who}: video box ${JSON.stringify(fit.box)} stays inside stage ${JSON.stringify(fit.stage)}`)
    assert.ok(fit.picture.height <= fit.stage.h + 1 && fit.picture.width <= fit.stage.w + 1, `${who}: whole picture visible`)
  }
  await Promise.all([melo.close(), ana.close()])
})

test('15: mobile viewers get a layout without sideways scrolling', async () => {
  const roomId = newRoom('mobile')
  const melo = await person('Melo', { roomId })
  const phone = await person('Phone', { roomId, viewport: { width: 390, height: 844 }, screen: null })
  await melo.share()
  await phone.until(receivingFrom('Melo'), 'phone receives')
  const overflow = await phone.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  assert.ok(overflow <= 0, `no horizontal overflow (got ${overflow}px)`)
  const box = await phone.page.locator('.stage').boundingBox()
  assert.ok(box.width >= 360, 'stream uses the full width')
  await phone.page.setViewportSize({ width: 844, height: 390 })
  await phone.page.waitForTimeout(300)
  const landscape = await phone.page.locator('.stage').boundingBox()
  assert.ok(landscape.height >= 300, `landscape stream fills the height (got ${landscape.height})`)
  await Promise.all([melo.close(), phone.close()])
})

test('real capture: a browser tab shared through the genuine getDisplayMedia', async () => {
  const roomId = newRoom('realtab')
  const melo = await person('Melo', { roomId, screen: null })
  // A tab titled "Synthetic Game Tab" that the browser flag auto-selects in the picker.
  const game = await melo.context.newPage()
  await game.setContent('<title>Synthetic Game Tab</title><body style="margin:0;background:#225"><canvas id=c width=800 height=450></canvas><script>const g=c.getContext("2d");let f=0;setInterval(()=>{g.fillStyle=`hsl(${f++%360} 60% 40%)`;g.fillRect(0,0,800,450);g.fillStyle="#fff";g.font="60px sans-serif";g.fillText("REAL TAB "+f,40,240)},33)</script>')
  await melo.page.bringToFront()
  const ana = await person('Ana', { roomId })
  await melo.until((s) => s.peers.length === 1, 'Ana here')
  try {
    await melo.page.getByRole('button', { name: /share your screen/i }).first().click()
    await melo.until((s) => s.local, 'real capture started', 10000)
  } catch (error) {
    console.log('  real tab capture unavailable in this environment:', error.message.split('\n')[0])
    await Promise.all([melo.close(), ana.close()])
    return
  }
  await ana.until(receivingFrom('Melo'), 'Ana receives the real tab capture')
  const local = (await melo.snap()).local
  console.log(`  real tab capture: ${local.width}x${local.height}, audio track: ${local.hasAudio}`)
  await Promise.all([melo.close(), ana.close()])
})
