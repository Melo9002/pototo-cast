/**
 * Timers that keep their pace in a background tab.
 *
 * While a game is in front, Chrome slows the PototoCast tab's own timers down to about one
 * wake-up a minute, so heartbeats and reconnects ran late and the room only recovered once
 * someone clicked back into the tab. Timers inside a dedicated worker are not slowed down,
 * so the worker keeps the time and posts back when each one is due. Without workers (tests,
 * old browsers) this falls back to the page's own timers.
 */

type Cancel = () => void

const workerSource = `
const timers = new Map()
onmessage = ({ data }) => {
  if (data.cancel) { clearTimeout(timers.get(data.id)); timers.delete(data.id); return }
  timers.set(data.id, setTimeout(() => { timers.delete(data.id); postMessage(data.id) }, data.ms))
}
`

let worker: Worker | null | undefined
const due = new Map<number, () => void>()
let nextId = 1

function timerWorker() {
  if (worker !== undefined) return worker
  worker = null
  try {
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL.createObjectURL !== 'function') return worker
    const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))
    const created = new Worker(url)
    created.onmessage = ({ data }: MessageEvent<number>) => {
      const callback = due.get(data)
      due.delete(data)
      callback?.()
    }
    worker = created
  } catch {
    worker = null
  }
  return worker
}

/** Run `callback` once after `ms`. Returns a function that cancels it. */
export function after(ms: number, callback: () => void): Cancel {
  const host = timerWorker()
  if (!host) {
    const timer = setTimeout(callback, ms)
    return () => clearTimeout(timer)
  }
  const id = nextId++
  due.set(id, callback)
  host.postMessage({ id, ms })
  return () => {
    if (!due.delete(id)) return
    host.postMessage({ id, cancel: true })
  }
}

/** Run `callback` every `ms` until cancelled. */
export function every(ms: number, callback: () => void): Cancel {
  let cancelNext: Cancel = () => {}
  let stopped = false
  const tick = () => {
    if (stopped) return
    cancelNext = after(ms, tick)
    callback()
  }
  cancelNext = after(ms, tick)
  return () => { stopped = true; cancelNext() }
}
