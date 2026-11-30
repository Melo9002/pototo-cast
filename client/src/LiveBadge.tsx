import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { listNames, useI18n } from './i18n'
import { elapsed, useNow } from './ui'

declare global {
  interface Window {
    documentPictureInPicture?: { requestWindow(options?: { width?: number; height?: number }): Promise<Window>; window: Window | null }
  }
}

export const canPopOut = typeof window !== 'undefined' && 'documentPictureInPicture' in window

const badgeCss = `
  * { box-sizing: border-box; margin: 0; }
  html, body { height: 100%; }
  body { font-family: ui-rounded, 'Nunito', 'Trebuchet MS', system-ui, sans-serif; background: #171339; color: #fff9e9; display: grid; place-items: center; padding: .6rem; }
  .badge { display: grid; gap: .45rem; width: 100%; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: .6rem; }
  .live { display: inline-flex; align-items: center; gap: .4rem; padding: .25rem .65rem; border-radius: 99px; background: #e0456f; color: #fff; font-weight: 900; font-size: .78rem; letter-spacing: .08em; }
  .live.off { background: #5b4aa8; }
  .live.idle { background: #8a3b5c; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: #fff; animation: pulse 1.4s infinite; }
  .off .dot { animation: none; opacity: .5; }
  .meta { display: flex; gap: .5rem; align-items: center; color: #ffca4a; font-weight: 800; font-size: .82rem; font-variant-numeric: tabular-nums; }
  .q { color: #dad2f5; font-weight: 700; }
  .who { color: #e9e3ff; font-size: .78rem; line-height: 1.35; }
  button { font: inherit; font-weight: 800; font-size: .8rem; border: 0; border-radius: 10px; padding: .5rem .7rem; color: #fff; background: #b83c60; cursor: pointer; }
  button:focus-visible { outline: 3px solid #ffca4a; outline-offset: 2px; }
  @keyframes pulse { 50% { opacity: .3; } }
  @media (prefers-reduced-motion: reduce) { .dot { animation: none; } }
`

export interface BadgeInfo {
  online: boolean
  watchers: string[]
  connecting: number
  quality: string
  since: number
  onStop(): void
}

function BadgeContent({ online, watchers, connecting, quality, since, onStop }: BadgeInfo) {
  const { t, lang } = useI18n()
  const now = useNow(true)
  const receiving = watchers.length > 0
  const who = !online ? t('offlineExplain')
    : receiving ? t('watching', { names: listNames(watchers, lang) })
    : connecting ? t('connectingTo', { names: String(connecting) })
    : t('watchersNone')
  return <div className="badge">
    <div className="row">
      <span className={!online ? 'live off' : receiving ? 'live' : 'live idle'}><span className="dot" />{online ? t('live') : t('notConnected')}</span>
      <span className="meta"><span>{elapsed(since, now)}</span><span className="q">{quality}</span></span>
    </div>
    <p className="who" role="status">{who}</p>
    <button onClick={onStop}>{t('stopSharing')}</button>
  </div>
}

/**
 * A tiny always-on-top window (Chrome/Edge Document Picture-in-Picture) so you can see that
 * you're live while your game covers the PototoCast tab. It shows over borderless and
 * windowed games; exclusive-fullscreen games may draw over it.
 */
export function PopOutBadge(props: BadgeInfo & { target: Window }) {
  const { lang } = useI18n()
  useEffect(() => {
    const doc = props.target.document
    const style = doc.createElement('style')
    style.textContent = badgeCss
    doc.head.append(style)
    doc.documentElement.lang = lang
    return () => style.remove()
  }, [props.target, lang])
  useEffect(() => { props.target.document.title = `PototoCast · ${props.online ? 'LIVE' : 'offline'}` }, [props.target, props.online])
  return createPortal(<BadgeContent {...props} />, props.target.document.body)
}

export async function openBadgeWindow() {
  const pip = window.documentPictureInPicture
  if (!pip) return undefined
  return pip.requestWindow({ width: 280, height: 150 })
}
