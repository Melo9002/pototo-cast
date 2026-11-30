import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import type { RoomSnapshot } from './room'
import { listNames, useI18n } from './i18n'
import { Mascot } from './ui'

interface Props {
  snapshot: RoomSnapshot
  onWatch(target: string): void
  onInvite(): void
  canShare: boolean
  onShare(): void
  /** Bumped when a friend's connection first comes up: a little sparkle. */
  celebrate: number
  /** Bumped when a friend joins: the mascot hops. */
  hop: number
}

const volumeKey = 'pototo-volume'

function savedVolume() {
  const value = Number(localStorage.getItem(volumeKey))
  return Number.isFinite(value) && value >= 0 && value <= 1 && localStorage.getItem(volumeKey) !== null ? value : 1
}

function sizeLabel(width?: number, height?: number) {
  return width && height ? `${width}×${height}` : undefined
}

export function Stage({ snapshot, onWatch, onInvite, canShare, onShare, celebrate, hop }: Props) {
  const { t, lang } = useI18n()
  const stage = useRef<HTMLElement>(null)
  const main = useRef<HTMLVideoElement>(null)
  const pip = useRef<HTMLVideoElement>(null)
  const [volume, setVolume] = useState(savedVolume)
  const [muted, setMuted] = useState(false)
  const [needsClick, setNeedsClick] = useState(false)
  const [hasFrames, setHasFrames] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [idle, setIdle] = useState(false)
  const [sparkle, setSparkle] = useState(false)
  const [hopping, setHopping] = useState(false)
  const [tip, setTip] = useState(0)
  const idleTimer = useRef<ReturnType<typeof setTimeout>>()

  const { peers, local, watching } = snapshot
  const sharers = peers.filter((peer) => peer.stream)
  const watchedPeer = sharers.find((peer) => peer.id === watching)
  const showingSelf = watching === 'self' && Boolean(local)
  const mainStream = watchedPeer?.stream ?? (showingSelf ? local?.stream : undefined)
  const hasAudio = Boolean(mainStream?.getAudioTracks().length)
  const choices = [...sharers.map((peer) => ({ id: peer.id, label: peer.name || t('friend') })), ...(local ? [{ id: 'self', label: t('you') }] : [])]

  // Hook the selected stream to the big video. Remote streams play with sound; our own is muted.
  useEffect(() => {
    const element = main.current
    if (!element) return
    if (element.srcObject !== (mainStream ?? null)) {
      element.srcObject = mainStream ?? null
      setHasFrames(false)
    }
    setNeedsClick(false)
    if (!mainStream) return
    element.muted = showingSelf || muted
    // Browsers block autoplay with sound until the page was clicked; fall back to muted.
    element.play().catch(() => {
      if (showingSelf) return
      element.muted = true
      setNeedsClick(mainStream.getAudioTracks().length > 0)
      return element.play()
    }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mainStream, showingSelf])

  useEffect(() => {
    const element = main.current
    if (!element) return
    element.volume = volume
    if (!needsClick) element.muted = showingSelf || muted
    try { localStorage.setItem(volumeKey, String(volume)) } catch { /* ignore */ }
  }, [volume, muted, needsClick, showingSelf])

  useEffect(() => {
    if (pip.current) pip.current.srcObject = local && !showingSelf ? local.stream : null
  }, [local?.stream, showingSelf, local])

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) { void document.exitFullscreen().catch(() => {}); return }
    const element = stage.current
    if (element?.requestFullscreen) { void element.requestFullscreen().catch(() => {}); return }
    // iPhone Safari only allows fullscreen on the video element itself.
    const video = main.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null
    video?.webkitEnterFullscreen?.()
  }, [])

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement))
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      // Stream shortcuts are off while typing or while a panel (settings, details) is open.
      if (target.closest('input, textarea, select, [contenteditable="true"], [aria-modal="true"]') || document.querySelector('[aria-modal="true"]') || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key === 'f' || event.key === 'F') { event.preventDefault(); toggleFullscreen() }
      if ((event.key === 'm' || event.key === 'M') && !showingSelf) setMuted((value) => !value)
    }
    document.addEventListener('fullscreenchange', onChange)
    window.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('fullscreenchange', onChange); window.removeEventListener('keydown', onKey) }
  }, [toggleFullscreen, showingSelf])

  // Controls fade away while watching (always in fullscreen) and come back on any movement.
  const wake = useCallback(() => {
    setIdle(false)
    clearTimeout(idleTimer.current)
    idleTimer.current = setTimeout(() => setIdle(true), 2600)
  }, [])
  useEffect(() => { wake(); return () => clearTimeout(idleTimer.current) }, [mainStream, fullscreen, wake])

  useEffect(() => {
    if (!celebrate) return
    setSparkle(true)
    const timer = setTimeout(() => setSparkle(false), 1400)
    return () => clearTimeout(timer)
  }, [celebrate])

  useEffect(() => {
    if (!hop) return
    setHopping(true)
    const timer = setTimeout(() => setHopping(false), 900)
    return () => clearTimeout(timer)
  }, [hop])

  const tips = t('waitingTips').split('|')
  useEffect(() => {
    if (mainStream) return
    const timer = setInterval(() => setTip((value) => value + 1), 6000)
    return () => clearInterval(timer)
  }, [mainStream])

  const unmute = () => {
    const element = main.current
    if (!element) return
    element.muted = false
    setMuted(false)
    setNeedsClick(false)
    void element.play().catch(() => {})
  }

  const receiving = watchedPeer?.stats?.receiving
  const measured = showingSelf
    ? sizeLabel(local?.width, local?.height) && t('measured', { size: sizeLabel(local?.width, local?.height)!, fps: Math.round(local?.frameRate ?? 0) || '–' })
    : receiving && sizeLabel(receiving.width, receiving.height) ? t('measured', { size: sizeLabel(receiving.width, receiving.height)!, fps: receiving.fps !== undefined ? Math.round(receiving.fps) : '–' }) : undefined
  const controlsHidden = idle && Boolean(mainStream) && !needsClick
  const names = peers.map((peer) => peer.name || t('friend'))

  return <section ref={stage} className={`stage${fullscreen ? ' is-fullscreen' : ''}${controlsHidden ? ' is-idle' : ''}`} aria-label={t('pickScreen')}
    onPointerMove={wake} onPointerDown={wake} onFocusCapture={wake}>
    <video ref={main} className="stage-video" autoPlay playsInline hidden={!mainStream}
      onLoadedData={() => setHasFrames(true)} onPlaying={() => setHasFrames(true)} onDoubleClick={toggleFullscreen} />

    {!mainStream && peers.length === 0 && <div className="empty">
      <Mascot className={`empty-mascot${hopping ? ' hop' : ''}`} />
      <h2>{t('waitingTitle')}</h2>
      <p>{t('waitingBody')}</p>
      <button className="primary" onClick={onInvite}>💌 {t('inviteHint')}</button>
      <p className="tip" aria-live="off">{tips[tip % tips.length]}</p>
    </div>}

    {!mainStream && peers.length > 0 && <div className="empty">
      <Mascot className={`empty-mascot${hopping ? ' hop' : ''}`} />
      <h2>{t('nobodyTitle')}</h2>
      <p>{t('nobodyBody', { names: listNames(names, lang), verb: t(names.length === 1 ? 'isHere' : 'areHere') })}</p>
      {canShare && !local && <button className="primary" onClick={onShare}>🎮 {t('share')}</button>}
    </div>}

    {mainStream && !hasFrames && <div className="stage-loading" role="status">
      <span className="spinner" aria-hidden="true" />{watchedPeer ? t('loadingStream', { name: watchedPeer.name || t('friend') }) : ''}
    </div>}

    {choices.length > 1 && <div className="picker" role="tablist" aria-label={t('pickScreen')}>
      {choices.map((choice) => <button key={choice.id} role="tab" aria-selected={choice.id === watching} className={choice.id === watching ? 'chip on' : 'chip'} onClick={() => onWatch(choice.id)}>
        {choice.id === 'self' ? '🎥' : '▶'} {choice.label}
      </button>)}
    </div>}
    {choices.length <= 1 && mainStream && <span className="stage-label">{showingSelf ? `🎥 ${t('selfPreview')}` : `▶ ${watchedPeer?.name || t('friend')}`}</span>}

    {needsClick && <button className="primary unmute" onClick={unmute}>🔊 {t('clickForSound')}</button>}

    {local && !showingSelf && <button className="pip" onClick={() => onWatch('self')} aria-label={t('selfPreview')}>
      <video ref={pip} autoPlay playsInline muted />
      <span className="pip-label">🎥 {t('you')}</span>
    </button>}

    {sparkle && <div className="sparkles" aria-hidden="true">{Array.from({ length: 10 }, (_, index) => <i key={index} style={{ '--i': index } as CSSProperties} />)}</div>}

    {mainStream && <div className="stage-controls">
      {mainStream && !showingSelf && (hasAudio ? <>
        <button className="icon-button" onClick={() => { setMuted(!muted); setNeedsClick(false) }} aria-label={muted ? t('unmute') : t('mute')} title={`${muted ? t('unmute') : t('mute')} (M)`}>{muted || volume === 0 ? '🔇' : '🔊'}</button>
        <input className="volume" type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume} aria-label={t('volume')}
          onChange={(event) => { setVolume(Number(event.target.value)); setMuted(false) }} />
      </> : <span className="no-audio">🔇 {t('noAudio')}</span>)}
      {measured && <span className="measured">{measured}</span>}
      <span className="spacer" />
      <button className="icon-button" onClick={toggleFullscreen} aria-label={fullscreen ? t('exitFullscreen') : t('fullscreen')} title={fullscreen ? t('exitFullscreen') : t('fullscreen')}>{fullscreen ? '⤡' : '⛶'}</button>
    </div>}
  </section>
}
