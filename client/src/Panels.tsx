import type { RoomSnapshot, PeerView } from './room'
import { estimatedUpload, formatBitrate, qualityLabel, uploadBudgets, type QualitySettings, type UploadLimit } from './quality'
import { useI18n, type Key, type Lang } from './i18n'
import { Segmented, Sheet, SignalBars } from './ui'
import { hasTurn } from './webrtc'
import type { DirectionStats } from './stats'
import { diagnosticsReport } from './diagnostics'
import { version } from '../package.json'
import { useState } from 'react'

interface SettingsProps {
  name: string
  onName(name: string): void
  quality: QualitySettings
  onQuality(quality: QualitySettings): void
  lang: Lang
  onLang(lang: Lang): void
  locked: boolean
  onLock(locked: boolean): void
  viewers: number
  live: boolean
  onClose(): void
}

export function SettingsPanel({ name, onName, quality, onQuality, lang, onLang, locked, onLock, viewers, live, onClose }: SettingsProps) {
  const { t } = useI18n()
  const estimate = estimatedUpload(quality, Math.max(1, viewers))
  return <Sheet title={t('settings')} onClose={onClose}>
    <div className="field">
      <label htmlFor="name-input">{t('yourName')}</label>
      <input id="name-input" value={name} maxLength={24} onChange={(event) => onName(event.target.value)} />
    </div>

    <fieldset className="field">
      <legend>{t('quality')} {live && <span className="tag live-tag">{t('live')}</span>}</legend>
      <div className="quality-grid">
        <span>{t('resolution')}</span>
        <Segmented label={t('resolution')} value={quality.resolution} onChange={(resolution) => onQuality({ ...quality, resolution })}
          options={[{ value: 720, label: '720p' }, { value: 1080, label: '1080p' }]} />
        <span>{t('frameRate')}</span>
        <Segmented label={t('frameRate')} value={quality.frameRate} onChange={(frameRate) => onQuality({ ...quality, frameRate })}
          options={[{ value: 30, label: '30 fps' }, { value: 60, label: '60 fps' }]} />
        <label htmlFor="upload-limit">{t('uploadLimit')}</label>
        <select id="upload-limit" value={quality.uploadLimit} onChange={(event) => onQuality({ ...quality, uploadLimit: event.target.value as UploadLimit })}>
          {(Object.keys(uploadBudgets) as UploadLimit[]).map((limit) => <option key={limit} value={limit}>{t(`upload${limit[0].toUpperCase()}${limit.slice(1)}` as Key)}</option>)}
        </select>
      </div>
      <p className="help">{t('estimate', { rate: formatBitrate(estimate)!, n: Math.max(1, viewers) })}</p>
      <p className="help">{t('uploadHelp')} {t('qualityHelp')}</p>
    </fieldset>

    <div className="field">
      <span className="field-label">{t('roomCode')}</span>
      <button className={locked ? 'toggle on' : 'toggle'} aria-pressed={locked} onClick={() => onLock(!locked)}>{locked ? `🔒 ${t('unlock')}` : `🔓 ${t('lock')}`}</button>
      <p className="help">{t('lockHint')}</p>
    </div>

    <div className="field">
      <label htmlFor="lang-select">{t('language')}</label>
      <select id="lang-select" value={lang} onChange={(event) => onLang(event.target.value as Lang)}>
        <option value="en">English</option>
        <option value="pt-BR">Português (BR)</option>
      </select>
    </div>
  </Sheet>
}

function percent(value?: number) {
  return value === undefined ? undefined : `${(value * 100).toFixed(value < 0.1 ? 1 : 0)}%`
}

function Direction({ stats, label, paused, idle }: { stats?: DirectionStats; label: string; paused?: boolean; idle: string }) {
  const { t } = useI18n()
  const na = t('diagNA')
  if (paused) return <div className="diag-row"><dt>{label}</dt><dd>{t('diagPaused')}</dd></div>
  if (!stats) return <div className="diag-row"><dt>{label}</dt><dd>{idle}</dd></div>
  const size = stats.width && stats.height ? `${stats.width}×${stats.height}` : na
  const fps = stats.fps !== undefined ? `${Math.round(stats.fps)} fps` : na
  const reason = stats.limitedBy ? ` · ${t('diagLimited', { reason: t((`reason_${['bandwidth', 'cpu'].includes(stats.limitedBy) ? stats.limitedBy : 'other'}`) as Key) })}` : ''
  return <div className="diag-row"><dt>{label}</dt><dd>{size} · {fps} · {formatBitrate(stats.bitrate) ?? na}{stats.loss !== undefined ? ` · ${t('diagLoss').toLowerCase()} ${percent(stats.loss)}` : ''}{reason}</dd></div>
}

function FriendCard({ peer, sharing }: { peer: PeerView; sharing: boolean }) {
  const { t } = useI18n()
  const stats = peer.stats
  const na = t('diagNA')
  const mediaKey: Record<PeerView['media'], Key> = { connecting: 'mediaConnecting', connected: 'mediaConnected', reconnecting: 'mediaReconnecting', failed: 'mediaFailed' }
  return <article className="diag-card">
    <header><b>{peer.name || t('friend')}</b><SignalBars level={peer.media === 'connected' ? stats?.quality ?? 'unknown' : 'poor'} /></header>
    <dl>
      <div className="diag-row"><dt>{t('diagConnection')}</dt><dd>{t(mediaKey[peer.media])}</dd></div>
      <div className="diag-row"><dt>{t('diagPath')}</dt><dd>{stats?.relayed === undefined ? na : stats.relayed ? t('diagRelayed') : t('diagDirect')}</dd></div>
      <div className="diag-row"><dt>{t('diagRtt')}</dt><dd>{stats?.rtt !== undefined ? `${Math.round(stats.rtt * 1000)} ms` : na}</dd></div>
      {sharing && <Direction label={t('diagSending')} stats={stats?.sending} paused={!peer.watchingMe} idle={t('diagNotSending')} />}
      <Direction label={t('diagReceiving')} stats={peer.stream ? stats?.receiving : undefined} idle={t('diagNotReceiving')} />
    </dl>
  </article>
}

export function DiagnosticsPanel({ snapshot, onClose }: { snapshot: RoomSnapshot; onClose(): void }) {
  const { t } = useI18n()
  const { local, peers, quality } = snapshot
  const serverKey: Record<RoomSnapshot['signaling'], Key> = { connecting: 'serverConnecting', online: 'serverOnline', retrying: 'serverRetrying', full: 'fullTitle', locked: 'lockedTitle', invalid: 'invalidTitle' }
  const measuredUpload = peers.reduce((total, peer) => total + (peer.stats?.sending?.bitrate ?? 0), 0)
  const hasUploadStats = peers.some((peer) => peer.stats?.sending?.bitrate !== undefined)
  const viewers = peers.filter((peer) => peer.watchingMe && peer.media !== 'failed').length
  return <Sheet title={t('details')} onClose={onClose} className="diag">
    <p className="help">{t('diagIntro')}</p>
    <dl className="diag-summary">
      <div className="diag-row"><dt>{t('diagServer')}</dt><dd>{t(serverKey[snapshot.signaling], { s: snapshot.retryInSeconds ?? 0 })}</dd></div>
      <div className="diag-row"><dt>TURN</dt><dd>{hasTurn ? '✓' : '–'}</dd></div>
    </dl>
    {local && <section>
      <h3>{t('diagYourStream')}</h3>
      <dl>
        <div className="diag-row"><dt>{t('diagSelected')}</dt><dd>{qualityLabel(quality)}</dd></div>
        <div className="diag-row"><dt>{t('diagCapturing')}</dt><dd>{local.width && local.height ? `${local.width}×${local.height}` : t('diagNA')}{local.frameRate ? ` · ${Math.round(local.frameRate)} fps` : ''}{local.surface ? ` · ${local.surface}` : ''} · {local.hasAudio ? '🔊' : '🔇'}</dd></div>
        <div className="diag-row"><dt>{t('diagUploadMeasured')}</dt><dd>{hasUploadStats ? formatBitrate(measuredUpload) : t('diagNA')}</dd></div>
        <div className="diag-row"><dt>{t('diagUploadEstimate')}</dt><dd>{viewers ? `≤ ${formatBitrate(estimatedUpload(quality, viewers))}` : '–'}</dd></div>
      </dl>
    </section>}
    {peers.length === 0 && <p className="help">{t('diagNoFriends')}</p>}
    {peers.map((peer) => <FriendCard key={peer.id} peer={peer} sharing={Boolean(local)} />)}
    <ConnectionLog />
  </Sheet>
}

function ConnectionLog() {
  const { t } = useI18n()
  const [status, setStatus] = useState<'idle' | 'copied' | 'manual'>('idle')
  const [text, setText] = useState('')
  const copy = async () => {
    const report = diagnosticsReport(version)
    setText(report)
    try {
      await navigator.clipboard.writeText(report)
      setStatus('copied')
    } catch {
      setStatus('manual')
    }
  }
  return <section className="diag-log">
    <h3>{t('diagLogTitle')}</h3>
    <p className="help">{t('diagLogHelp')}</p>
    <button className="small" onClick={() => void copy()}>{status === 'copied' ? `✓ ${t('diagLogCopied')}` : `📋 ${t('diagCopyLog')}`}</button>
    {status === 'manual' && <>
      <p className="help" role="status">{t('diagLogManual')}</p>
      <textarea className="diag-log-text" readOnly value={text} rows={8} onFocus={(event) => event.currentTarget.select()} />
    </>}
  </section>
}
