import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Room, type PeerView, type RoomEvent, type RoomSnapshot } from './room'
import { qualityLabel, type QualitySettings } from './quality'
import { listNames, useI18n, type Key, type Lang } from './i18n'
import { worstQuality } from './stats'
import { Stage } from './Stage'
import { DiagnosticsPanel, SettingsPanel } from './Panels'
import { PopOutBadge, canPopOut, openBadgeWindow } from './LiveBadge'
import { Mascot, SignalBars, Toasts, avatarHue, elapsed, initials, useNow, useToasts } from './ui'
import { roomUrl } from './rooms'

const signalingUrl = import.meta.env.VITE_SIGNALING_URL || `ws://${window.location.hostname || 'localhost'}:8787`
export const canShare = typeof navigator.mediaDevices?.getDisplayMedia === 'function'
const echoKey = 'pototo-echo-hint-seen'

interface Props {
  roomId: string
  name: string
  onName(name: string): void
  quality: QualitySettings
  onQuality(quality: QualitySettings): void
  lang: Lang
  onLang(lang: Lang): void
  onLeave(): void
  onNewRoom(): void
}

type HintKey = 'hintWindow' | 'hintNoAudio' | 'hintTab' | 'hintEcho'

export function RoomView({ roomId, name, onName, quality, onQuality, lang, onLang, onLeave, onNewRoom }: Props) {
  const { t } = useI18n()
  const room = useRef<Room>()
  const [snapshot, setSnapshot] = useState<RoomSnapshot>()
  const { toasts, push, dismiss } = useToasts()
  const [panel, setPanel] = useState<'settings' | 'details'>()
  const [celebrate, setCelebrate] = useState(0)
  const [hop, setHop] = useState(0)
  const [badge, setBadge] = useState<Window>()
  const [copied, setCopied] = useState(false)
  const [dismissedHints, setDismissedHints] = useState<Set<string>>(() => new Set(localStorage.getItem(echoKey) ? ['hintEcho'] : []))
  const tRef = useRef(t)
  tRef.current = t

  // One Room per room id. Name and quality changes are sent to the live room separately.
  useEffect(() => {
    const current = new Room(roomId, signalingUrl, name, quality)
    room.current = current
    const unsubscribe = current.subscribe(setSnapshot)
    const offEvents = current.onEvent((event: RoomEvent) => {
      const t = tRef.current
      const who = 'name' in event ? event.name || t('friend') : ''
      switch (event.type) {
        case 'friend-joined': push({ text: t('friendJoined', { name: who }), tone: 'happy', mascot: true }); setHop((n) => n + 1); break
        case 'friend-left': push({ text: t('friendLeft', { name: who }) }); break
        case 'first-connection': push({ text: t('firstConnection', { name: who }), tone: 'happy' }); setCelebrate((n) => n + 1); break
        case 'capture-ended': push({ text: t('captureEnded') }); break
        case 'lock-changed': push({ text: event.locked ? (event.byMe ? t('lockedByYou') : t('lockedBy', { name: who })) : t('unlocked') }); break
        case 'media-failed': push({ text: t('mediaFailedToast', { name: who }), tone: 'warn' }, 8000); break
        case 'signal-error': push({ text: t('signalError'), tone: 'warn' }, 8000); break
      }
    })
    current.start()
    return () => { offEvents(); unsubscribe(); current.leave(); if (room.current === current) room.current = undefined }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId])

  const first = useRef(true)
  useEffect(() => { if (first.current) { first.current = false; return } void room.current?.setQuality(quality) }, [quality])
  useEffect(() => {
    const timer = setTimeout(() => room.current?.setName(name), 500)
    return () => clearTimeout(timer)
  }, [name])

  // Test hook for the browser integration tests (development builds only).
  useEffect(() => { if (import.meta.env.DEV) Object.assign(window, { __pototo: { room: room.current, snapshot } }) }, [snapshot])

  const local = snapshot?.local
  const online = snapshot?.signaling === 'online'
  const peers = snapshot?.peers ?? []
  const now = useNow(Boolean(local))

  // Close the pop-out badge when sharing ends.
  useEffect(() => { if (!local) setBadge((open) => { open?.close(); return undefined }) }, [local])

  // The tab title doubles as a live indicator while you're in another window.
  useEffect(() => {
    const watched = peers.find((peer) => peer.id === snapshot?.watching && peer.stream)
    document.title = local ? (online ? '🔴 LIVE · PototoCast' : '⚪ PototoCast (offline)') : watched ? `▶ ${watched.name || t('friend')} · PototoCast` : 'PototoCast'
    return () => { document.title = 'PototoCast' }
  }, [local, online, peers, snapshot?.watching, t])

  const share = useCallback(async () => {
    try {
      await room.current?.shareScreen()
    } catch (error) {
      const name = error instanceof DOMException ? error.name : ''
      const key: Key = name === 'NotAllowedError' || name === 'AbortError' ? 'shareCancelled' : name === 'NotReadableError' ? 'shareNotReadable' : name === 'NotFoundError' ? 'shareNotFound' : name === 'NotSupportedError' ? 'shareUnsupported' : 'shareFailed'
      push({ text: t(key), tone: key === 'shareCancelled' ? 'info' : 'warn' })
    }
  }, [push, t])

  const invite = useCallback(async () => {
    const link = roomUrl(roomId)
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2200)
      push({ text: t('copied'), tone: 'happy' }, 3000)
    } catch {
      window.prompt(t('copyFallback'), link)
    }
  }, [push, roomId, t])

  const popOut = async () => {
    try {
      const target = await openBadgeWindow()
      if (!target) return
      target.addEventListener('pagehide', () => setBadge((open) => open === target ? undefined : open))
      setBadge(target)
    } catch { /* the browser refused; the in-page LIVE bar still works */ }
  }

  const hint = useMemo<HintKey | undefined>(() => {
    if (!local) return undefined
    const surface = local.surface
    const candidates: HintKey[] = []
    if (!local.hasAudio) candidates.push(surface === 'window' ? 'hintWindow' : 'hintNoAudio')
    else if (surface === 'browser') candidates.push('hintTab')
    else candidates.push('hintEcho')
    return candidates.find((key) => !dismissedHints.has(key === 'hintEcho' ? key : `${key}:${local.stream.id}`))
  }, [local, dismissedHints])

  const dismissHint = (key: HintKey) => {
    if (key === 'hintEcho') { try { localStorage.setItem(echoKey, '1') } catch { /* ignore */ } }
    setDismissedHints((set) => new Set(set).add(key === 'hintEcho' ? key : `${key}:${local?.stream.id}`))
  }

  if (snapshot && ['full', 'locked', 'invalid'].includes(snapshot.signaling)) {
    return <RoomProblem kind={snapshot.signaling as 'full' | 'locked' | 'invalid'} max={snapshot.max} onRetry={() => window.location.reload()} onNewRoom={onNewRoom} onHome={onLeave} />
  }

  const receiving = peers.filter((peer) => peer.receivingMe)
  const connecting = peers.filter((peer) => peer.watchingMe && !peer.receivingMe && peer.media !== 'failed')
  const elsewhere = peers.filter((peer) => !peer.watchingMe)
  const unreachable = peers.filter((peer) => peer.media === 'failed')
  const names = (list: PeerView[]) => listNames(list.map((peer) => peer.name || t('friend')), lang)
  const linkLevel = online ? peers.length ? worstQuality(peers.map((peer) => peer.media === 'failed' ? 'poor' : peer.stats?.quality ?? 'unknown')) : 'none' : 'poor'
  const serverText = !snapshot || snapshot.signaling === 'connecting' ? t('serverConnecting') : snapshot.signaling === 'retrying' ? t('serverRetrying', { s: snapshot.retryInSeconds ?? 1 }) : undefined
  const viewerCount = peers.filter((peer) => peer.watchingMe && peer.media !== 'failed').length

  return <div className="room-app">
    <header className="room-bar">
      <a className="logo small" href="./" onClick={(event) => { event.preventDefault(); onLeave() }} aria-label={`PototoCast · ${t('leave')}`}>
        <span className="logo-spud" aria-hidden="true">🥔</span><span className="logo-word">pototo<b>cast</b></span>
      </a>

      <div className="room-chip">
        {snapshot?.locked && <span className="tag" title={t('lockHint')}>🔒 {t('locked')}</span>}
        <span className="room-code" title={roomId}>{t('roomCode')} <code>{roomId.slice(0, 6)}…</code></span>
        <button className={copied ? 'small copied' : 'small'} onClick={() => void invite()} title={t('inviteHint')}>{copied ? '✓' : '💌'} {t('invite')}</button>
      </div>

      <ul className="people" aria-label={t('hereCount', { n: peers.length + 1 })}>
        <li className="avatar me" style={{ '--hue': avatarHue(name) } as CSSProperties} title={`${name} (${t('you')})`}>
          <span aria-hidden="true">{initials(name)}</span>{local && <i className="badge-dot live" aria-hidden="true" />}
          <span className="sr-only">{name} ({t('you')})</span>
        </li>
        {peers.map((peer) => {
          const label = `${peer.name || t('friend')}: ${t(({ connecting: 'mediaConnecting', connected: 'mediaConnected', reconnecting: 'mediaReconnecting', failed: 'mediaFailed' } as const)[peer.media])}${peer.stream ? ' · 🎮' : ''}${peer.receivingMe ? ' · 👀' : ''}`
          return <li key={peer.id} className={`avatar media-${peer.media}`} style={{ '--hue': avatarHue(peer.name) } as CSSProperties} title={label}>
            <span aria-hidden="true">{initials(peer.name)}</span>
            {peer.stream && <i className="badge-dot sharing" aria-hidden="true">🎮</i>}
            {peer.media !== 'connected' && <i className="badge-dot state" aria-hidden="true">{peer.media === 'failed' ? '!' : '…'}</i>}
            <span className="sr-only">{label}</span>
          </li>
        })}
      </ul>

      <button className="conn" onClick={() => setPanel('details')} title={t('details')} aria-label={`${t('details')}: ${serverText ?? ''}`}>
        {serverText ? <span className="conn-server"><span className="spinner small" aria-hidden="true" />{serverText}</span> : <SignalBars level={linkLevel} />}
      </button>

      <span className="bar-spacer" />

      {canShare && <div className="share-controls">
        {!local ? <>
          <button className="primary" onClick={() => void share()} disabled={!snapshot}>🎮 {t('share')}</button>
          <button className="small quality-chip" onClick={() => setPanel('settings')} title={t('quality')}>{qualityLabel(quality)} ▾</button>
        </> : <>
          <span className={online ? 'live-pill' : 'live-pill off'}><span className="dot" aria-hidden="true" />{online ? t('live') : t('notConnected')} <time>{elapsed(local.startedAt, now)}</time></span>
          <button className="small" onClick={() => void share()}>{t('switchScreen')}</button>
          <button className="small danger" onClick={() => room.current?.stopSharing()}>{t('stop')}</button>
        </>}
      </div>}

      <button className="icon-button" onClick={() => setPanel('settings')} aria-label={t('settings')} title={t('settings')}>⚙️</button>
      <button className="small quiet leave" onClick={onLeave} aria-label={t('leave')}><span aria-hidden="true" className="leave-icon">🚪</span><span className="leave-label">{t('leave')}</span></button>
    </header>

    {snapshot?.signaling === 'retrying' && <p className="banner warn" role="status">{t('serverRetryingLong', { s: snapshot.retryInSeconds ?? 1 })}</p>}

    {local && <div className={online ? 'live-strip' : 'live-strip off'} role="status">
      <span className="live-who">
        {!online ? t('offlineExplain') : <>
          {receiving.length > 0 && <span className="who ok">👀 {t('watching', { names: names(receiving) })}</span>}
          {connecting.length > 0 && <span className="who wait">⏳ {t('connectingTo', { names: names(connecting) })}</span>}
          {elsewhere.length > 0 && <span className="who dim">↪ {t('elsewhere', { names: names(elsewhere) })}</span>}
          {unreachable.length > 0 && <span className="who bad">⚠ {t('cantReach', { names: names(unreachable) })}</span>}
          {peers.length === 0 && <span className="who dim">{t('watchersNone')}</span>}
        </>}
      </span>
      <button className="small quality-chip" onClick={() => setPanel('settings')}>{qualityLabel(quality)} ▾</button>
      {canPopOut && !badge && <button className="small popout" onClick={() => void popOut()} title={t('popOutHint')}>📌 {t('popOut')}</button>}
    </div>}

    {hint && <div className={`hint${hint === 'hintEcho' ? '' : ' hint-warn'}`} role="note">
      <span>{hint === 'hintEcho' ? '🎧' : '🔇'} {t(hint)}</span>
      <button className="small quiet" onClick={() => dismissHint(hint)}>{t('gotIt')}</button>
    </div>}

    {snapshot && <Stage snapshot={snapshot} onWatch={(target) => room.current?.setWatching(target)} onInvite={() => void invite()} canShare={canShare} onShare={() => void share()} celebrate={celebrate} hop={hop} />}

    <Toasts toasts={toasts} dismiss={dismiss} />

    {panel === 'settings' && <SettingsPanel name={name} onName={onName} quality={quality} onQuality={onQuality} lang={lang} onLang={onLang}
      locked={Boolean(snapshot?.locked)} onLock={(locked) => room.current?.setLocked(locked)} viewers={viewerCount} live={Boolean(local)} onClose={() => setPanel(undefined)} />}
    {panel === 'details' && snapshot && <DiagnosticsPanel snapshot={snapshot} onClose={() => setPanel(undefined)} />}

    {badge && local && <PopOutBadge target={badge} online={online} watchers={receiving.map((peer) => peer.name || t('friend'))} connecting={connecting.length}
      quality={qualityLabel(quality)} since={local.startedAt} onStop={() => room.current?.stopSharing()} />}
  </div>
}

export function RoomProblem({ kind, max, onRetry, onNewRoom, onHome }: { kind: 'full' | 'locked' | 'invalid'; max?: number; onRetry(): void; onNewRoom(): void; onHome(): void }) {
  const { t } = useI18n()
  const title: Key = kind === 'full' ? 'fullTitle' : kind === 'locked' ? 'lockedTitle' : 'invalidTitle'
  const body: Key = kind === 'full' ? 'fullBody' : kind === 'locked' ? 'lockedBody' : 'invalidBody'
  return <main className="problem">
    <Mascot className="problem-mascot" />
    <h1>{t(title)}</h1>
    <p>{t(body, { max: max ?? 6 })}</p>
    <div className="problem-actions">
      {kind !== 'invalid' && <button onClick={onRetry}>{t('tryAgain')}</button>}
      <button className="primary" onClick={onNewRoom}>{t('createOwn')}</button>
      <button className="quiet" onClick={onHome}>{t('backHome')}</button>
    </div>
  </main>
}
