import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

declare global {
  interface Window {
    documentPictureInPicture?: { requestWindow(options?: { width?: number; height?: number }): Promise<Window>; window: Window | null }
  }
}

export const canPopOut = typeof window !== 'undefined' && 'documentPictureInPicture' in window

const badgeCss = `
  * { box-sizing: border-box; margin: 0; }
  body { font-family: ui-rounded, 'Trebuchet MS', system-ui, sans-serif; background: #171339; color: #fff9e9; display: grid; place-items: center; height: 100vh; padding: .6rem; }
  .badge { display: grid; gap: .45rem; width: 100%; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: .6rem; }
  .live { display: inline-flex; align-items: center; gap: .4rem; padding: .25rem .6rem; border-radius: 99px; background: #b83c60; font-weight: 900; font-size: .8rem; letter-spacing: .08em; }
  .live.off { background: #4a3c91; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: #fff; animation: pulse 1.4s infinite; }
  .off .dot { animation: none; opacity: .5; }
  .time { font-variant-numeric: tabular-nums; color: #ffca4a; font-weight: 800; font-size: .85rem; }
  .who { color: #dad2f5; font-size: .78rem; line-height: 1.3; }
  button { font: inherit; font-weight: 800; font-size: .78rem; border: 0; border-radius: 10px; padding: .45rem .7rem; color: #fff; background: #b83c60; cursor: pointer; }
  @keyframes pulse { 50% { opacity: .3; } }
  @media (prefers-reduced-motion: reduce) { .dot { animation: none; } }
`

export function elapsed(since: number, now: number) {
  const seconds = Math.max(0, Math.floor((now - since) / 1000))
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const pad = (value: number) => String(value).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

export function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])
  return now
}

interface BadgeProps { online: boolean; viewers: string[]; since: number; onStop(): void }

function BadgeContent({ online, viewers, since, onStop }: BadgeProps) {
  const now = useNow(true)
  const who = !online ? 'Not connected. Nobody can see you right now.'
    : viewers.length ? `Watching: ${viewers.join(', ')}` : 'Nobody’s here yet.'
  return <div className="badge">
    <div className="row">
      <span className={online ? 'live' : 'live off'}><span className="dot" />{online ? 'LIVE' : 'OFFLINE'}</span>
      <span className="time">{elapsed(since, now)}</span>
    </div>
    <p className="who">{who}</p>
    <button onClick={onStop}>Stop sharing</button>
  </div>
}

/**
 * A tiny always-on-top window (Chrome/Edge Document Picture-in-Picture) so you can see that
 * you're live while your game covers the PototoCast tab.
 */
export function PopOutBadge(props: BadgeProps & { target: Window }) {
  useEffect(() => {
    const style = props.target.document.createElement('style')
    style.textContent = badgeCss
    props.target.document.head.append(style)
    props.target.document.title = 'PototoCast LIVE'
    return () => style.remove()
  }, [props.target])
  return createPortal(<BadgeContent {...props} />, props.target.document.body)
}

export async function openBadgeWindow() {
  const pip = window.documentPictureInPicture
  if (!pip) return undefined
  return pip.requestWindow({ width: 260, height: 130 })
}
