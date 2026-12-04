import { InvalidRoomError, RoomFullError, RoomLockedError, SignalingClient, wakeSignalingServer, type SignalMessage } from './signaling'
import { ScreenPeer } from './webrtc'
import { captureConstraints, perViewerBitrate, saveQuality, scaleDownFactor, type QualitySettings } from './quality'
import type { PeerStats } from './stats'
import { logEvent, peerLabel } from './diagnostics'
import { after } from './timers'

/** Connection to the PototoCast server (finding friends), not the video itself. */
export type SignalingState = 'connecting' | 'online' | 'retrying' | 'full' | 'locked' | 'invalid'
/** The direct browser-to-browser connection with one friend. */
export type MediaState = 'connecting' | 'connected' | 'reconnecting' | 'failed'

export interface PeerView {
  id: string
  name: string
  media: MediaState
  /** Their screen, once tracks arrived and until they stop sharing. */
  stream?: MediaStream
  /** They told us they want our screen right now. */
  watchingMe: boolean
  /** We're sharing, they want it, and our video bytes are measurably reaching the network. */
  receivingMe: boolean
  stats?: PeerStats
}

export interface LocalShare {
  stream: MediaStream
  /** "monitor", "window" or "browser" when the browser says so. */
  surface?: string
  hasAudio: boolean
  startedAt: number
  width?: number
  height?: number
  frameRate?: number
}

export interface RoomSnapshot {
  signaling: SignalingState
  retryInSeconds?: number
  max: number
  locked: boolean
  peers: PeerView[]
  local?: LocalShare
  quality: QualitySettings
  /** Peer id whose screen we're watching, "self" for our own preview, or undefined for nothing. */
  watching?: string
}

export type RoomEvent =
  | { type: 'friend-joined'; name: string }
  | { type: 'friend-left'; name: string }
  | { type: 'first-connection'; name: string }
  | { type: 'capture-ended' }
  | { type: 'lock-changed'; locked: boolean; byMe: boolean; name?: string }
  | { type: 'media-failed'; name: string }
  | { type: 'signal-error' }

type PeerEntry = {
  peer: ScreenPeer
  name: string
  order: number
  media: MediaState
  stream?: MediaStream
  watchingMe: boolean
  /** What we last told them about watching their screen. */
  sentWatch?: boolean
  everConnected: boolean
  stats?: PeerStats
  cancelDisconnectTimer?: () => void
}

const retryDelaysMs = [1000, 2000, 4000, 8000, 15000]
const statsIntervalMs = 2000
const maxNameLength = 24

export function cleanName(name: string) {
  return name.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxNameLength)
}

function mediaStateOf(state: RTCPeerConnectionState): MediaState {
  if (state === 'connected') return 'connected'
  if (state === 'disconnected') return 'reconnecting'
  if (state === 'failed' || state === 'closed') return 'failed'
  return 'connecting'
}

/**
 * Everything about being in a room: the signaling socket (with automatic reconnects), one
 * WebRTC connection per friend, this person's own screen, who watches what, and live stats.
 * Everyone is equal; anyone can share, watch, or both.
 */
export class Room {
  private signaling?: SignalingClient
  private peers = new Map<string, PeerEntry>()
  private local?: LocalShare
  private state: SignalingState = 'connecting'
  private retryInSeconds?: number
  private max = 6
  private locked = false
  private watching?: string
  /** True when the person picked what to watch; otherwise we follow whoever is sharing. */
  private pinned = false
  private selfId?: string
  private hasJoined = false
  private closed = false
  private retries = 0
  private joinCounter = 0
  private cancelRetry?: () => void
  private statsTimer?: ReturnType<typeof setInterval>
  private listeners = new Set<(snapshot: RoomSnapshot) => void>()
  private eventListeners = new Set<(event: RoomEvent) => void>()
  private readonly onOnline = () => { logEvent('network online'); this.wake() }
  private readonly onOffline = () => logEvent('network offline')
  private readonly onVisible = () => {
    logEvent(`tab ${document.visibilityState}`)
    if (document.visibilityState === 'visible') this.wake()
  }

  constructor(readonly id: string, private readonly url: string, private name: string, private quality: QualitySettings) {}

  subscribe(listener: (snapshot: RoomSnapshot) => void) {
    this.listeners.add(listener)
    listener(this.snapshot())
    return () => { this.listeners.delete(listener) }
  }

  onEvent(listener: (event: RoomEvent) => void) {
    this.eventListeners.add(listener)
    return () => { this.eventListeners.delete(listener) }
  }

  start() {
    wakeSignalingServer(this.url)
    logEvent('room start')
    window.addEventListener('online', this.onOnline)
    window.addEventListener('offline', this.onOffline)
    document.addEventListener('visibilitychange', this.onVisible)
    this.statsTimer = setInterval(() => void this.collectStats(), statsIntervalMs)
    void this.connect()
  }

  leave() {
    this.closed = true
    logEvent('room leave')
    this.cancelRetry?.()
    clearInterval(this.statsTimer)
    window.removeEventListener('online', this.onOnline)
    window.removeEventListener('offline', this.onOffline)
    document.removeEventListener('visibilitychange', this.onVisible)
    this.stopTracks()
    this.local = undefined
    this.peers.forEach((entry) => this.disposePeer(entry))
    this.peers.clear()
    this.signaling?.close()
    this.signaling = undefined
    this.listeners.clear()
    this.eventListeners.clear()
  }

  setName(name: string) {
    this.name = cleanName(name) || 'Friend'
    this.peers.forEach((_, peerId) => this.signaling?.send({ type: 'hello', to: peerId, name: this.name }))
  }

  /** Choose whose screen to watch ("self" shows your own preview). Unwatched sharers pause. */
  setWatching(target: string | undefined) {
    this.watching = target
    this.pinned = target !== undefined
    this.syncWatching()
    this.emit()
  }

  setLocked(locked: boolean) {
    this.signaling?.send({ type: 'lock', locked })
  }

  async setQuality(quality: QualitySettings) {
    this.quality = quality
    saveQuality(quality)
    const video = this.local?.stream.getVideoTracks()[0]
    if (video) {
      // Re-aim the capture itself (no new picker); the encoder plan below covers what it can't.
      await video.applyConstraints(captureConstraints(quality)).catch(() => {})
      this.refreshLocalSettings()
    }
    this.updatePlans()
    this.emit()
  }

  async shareScreen() {
    const options = {
      video: captureConstraints(this.quality),
      // Screen/tab/system sound only; the microphone is never requested. Voice-call
      // processing makes game audio worse, so it is switched off.
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
      systemAudio: 'include',
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'include',
      monitorTypeSurfaces: 'include',
    }
    const stream = await navigator.mediaDevices.getDisplayMedia(options as DisplayMediaStreamOptions)
    if (this.closed) { stream.getTracks().forEach((track) => track.stop()); return }
    const [video] = stream.getVideoTracks()
    if (!video) { stream.getTracks().forEach((track) => track.stop()); throw new DOMException('No video track', 'NotFoundError') }
    // Games are about motion: prefer smooth frames over pixel-perfect stills.
    if ('contentHint' in video) video.contentHint = 'motion'
    stream.getAudioTracks().forEach((track) => {
      if ('contentHint' in track) track.contentHint = 'music'
      // Marcos saw system audio come and go; these say whether the capture itself stalled.
      track.addEventListener('mute', () => logEvent('share audio muted by browser'))
      track.addEventListener('unmute', () => logEvent('share audio unmuted'))
      track.addEventListener('ended', () => logEvent('share audio ended'))
    })
    video.addEventListener('ended', () => {
      if (this.local?.stream !== stream) return
      this.stopSharing()
      this.notify({ type: 'capture-ended' })
    })
    const previous = this.local?.stream
    this.local = { stream, hasAudio: stream.getAudioTracks().length > 0, startedAt: this.local?.startedAt ?? Date.now() }
    this.refreshLocalSettings()
    logEvent(previous ? 'share switched' : 'share started', `surface=${this.local.surface ?? '?'} audio=${this.local.hasAudio}`)
    this.updatePlans()
    this.syncWatching()
    await Promise.all([...this.peers.values()].map(({ peer }) => peer.setScreen(stream)))
    // Stop the old capture only after every friend switched over, so the stream never blinks off.
    previous?.getTracks().forEach((track) => track.stop())
    this.emit()
  }

  stopSharing() {
    if (!this.local) return
    logEvent('share stopped')
    this.stopTracks()
    this.local = undefined
    this.peers.forEach(({ peer }) => void peer.setScreen(undefined))
    this.signaling?.send({ type: 'share-stopped' })
    if (this.watching === 'self') { this.watching = undefined; this.pinned = false }
    this.syncWatching()
    this.emit()
  }

  /** The tab woke up or the network came back: check the socket and retry right away. */
  wake() {
    if (this.closed) return
    if (this.state === 'retrying') {
      logEvent('wake: retrying server now')
      this.cancelRetry?.()
      this.retries = 0
      void this.connect()
      return
    }
    this.signaling?.probe()
    this.peers.forEach((entry) => { if (entry.media !== 'connected' && !entry.peer.polite) entry.peer.restartIce() })
  }

  private stopTracks() {
    this.local?.stream.getTracks().forEach((track) => track.stop())
  }

  private refreshLocalSettings() {
    const video = this.local?.stream.getVideoTracks()[0]
    if (!this.local || !video) return
    const settings = video.getSettings() as MediaTrackSettings & { displaySurface?: string }
    this.local.surface = settings.displaySurface
    this.local.width = settings.width
    this.local.height = settings.height
    this.local.frameRate = settings.frameRate
  }

  // ---- signaling ---------------------------------------------------------------------------

  private async connect() {
    if (this.closed) return
    const client = new SignalingClient()
    this.signaling = client
    if (this.retries === 0) this.setState('connecting')
    try {
      const joined = await client.connect(this.url, this.id, (message) => this.onSignal(message), () => this.onDisconnect(client))
      if (this.closed) { client.close(); return }
      this.max = joined.max
      this.locked = Boolean(joined.locked)
      this.selfId = joined.id
    } catch (error) {
      if (this.closed || this.signaling !== client) return
      this.signaling = undefined
      if (error instanceof InvalidRoomError) { this.setState('invalid'); return }
      if (error instanceof RoomLockedError) { this.setState('locked'); return }
      // A fresh visitor finding a full room should be told. After a reconnect the "full"
      // room is usually our own stale socket that the server hasn't dropped yet.
      if (error instanceof RoomFullError && !this.hasJoined) { if (error.max) this.max = error.max; this.setState('full'); return }
      this.scheduleReconnect()
      return
    }
    this.hasJoined = true
    this.retries = 0
    this.retryInSeconds = undefined
    this.setState('online')
  }

  private setState(state: SignalingState) {
    this.state = state
    this.emit()
  }

  private scheduleReconnect() {
    const delay = retryDelaysMs[Math.min(this.retries, retryDelaysMs.length - 1)]
    this.retries += 1
    this.retryInSeconds = Math.round(delay / 1000)
    if (this.retries === 1) wakeSignalingServer(this.url)
    logEvent('server retry scheduled', `in=${delay}ms attempt=${this.retries}`)
    this.setState('retrying')
    this.cancelRetry = after(delay, () => void this.connect())
  }

  private onDisconnect(client: SignalingClient) {
    if (this.closed || this.signaling !== client) return
    this.signaling = undefined
    logEvent('server lost', `dropping ${this.peers.size} peer connection(s)`)
    // The server tells everyone we left, and reintroduces us to whoever is still here.
    this.peers.forEach((entry) => this.disposePeer(entry))
    this.peers.clear()
    this.scheduleReconnect()
  }

  private onSignal(message: SignalMessage) {
    void this.handleSignal(message).catch((error) => {
      console.warn('Signal handling failed', error)
      this.notify({ type: 'signal-error' })
    })
  }

  private async handleSignal(message: SignalMessage) {
    switch (message.type) {
      case 'peer-ready': return this.addPeer(message.peerId, message.polite)
      case 'description': await this.entry(message.from)?.peer.handleDescription(message.description); return
      case 'ice-candidate': await this.entry(message.from)?.peer.handleCandidate(message.candidate); return
      case 'hello': {
        const entry = this.entry(message.from)
        if (!entry) return
        const first = entry.name === ''
        entry.name = cleanName(String(message.name)) || '🥔'
        if (first) this.notify({ type: 'friend-joined', name: entry.name })
        this.emit()
        return
      }
      case 'watch': {
        const entry = this.entry(message.from)
        if (!entry || entry.watchingMe === message.watching) return
        entry.watchingMe = message.watching
        this.updatePlans()
        this.emit()
        return
      }
      case 'share-stopped': {
        const entry = this.entry(message.from)
        if (!entry) return
        entry.stream = undefined
        entry.sentWatch = undefined
        this.syncWatching()
        this.emit()
        return
      }
      case 'room-state': {
        if (this.locked === message.locked) return
        this.locked = message.locked
        const byMe = message.by === this.selfId
        this.notify({ type: 'lock-changed', locked: message.locked, byMe, name: byMe ? undefined : this.peers.get(message.by ?? '')?.name })
        this.emit()
        return
      }
      case 'peer-left': {
        const entry = this.peers.get(message.peerId)
        if (!entry) return
        this.disposePeer(entry)
        this.peers.delete(message.peerId)
        if (entry.name) this.notify({ type: 'friend-left', name: entry.name })
        this.syncWatching()
        this.updatePlans()
        this.emit()
        return
      }
      default: return
    }
  }

  private entry(peerId: string | undefined) {
    return peerId ? this.peers.get(peerId) : undefined
  }

  // ---- friends -----------------------------------------------------------------------------

  private addPeer(peerId: string, polite: boolean) {
    const old = this.peers.get(peerId)
    if (old) this.disposePeer(old)
    const peer = new ScreenPeer(
      polite,
      (signal) => this.signaling?.send({ ...signal, to: peerId } as SignalMessage),
      (stream) => this.onRemoteStream(peerId, peer, stream),
      (state) => this.onPeerState(peerId, peer, state),
    )
    // Name arrives with their "hello"; '' marks "not introduced yet".
    const entry: PeerEntry = { peer, name: old?.name ?? '', order: old?.order ?? ++this.joinCounter, media: 'connecting', watchingMe: true, everConnected: false }
    this.peers.set(peerId, entry)
    this.signaling?.send({ type: 'hello', to: peerId, name: this.name })
    // The newcomer's side opens a tiny data channel so the direct connection is set up (and
    // measurable) even before anyone shares. Screens then start much faster.
    if (!polite) peer.connection.createDataChannel('pototo')
    if (this.local) void peer.setScreen(this.local.stream)
    this.updatePlans()
    this.emit()
  }

  private onRemoteStream(peerId: string, peer: ScreenPeer, stream: MediaStream) {
    const entry = this.peers.get(peerId)
    if (!entry || entry.peer !== peer) return
    if (entry.stream !== stream) entry.stream = stream
    this.syncWatching()
    this.emit()
  }

  private onPeerState(peerId: string, peer: ScreenPeer, state: RTCPeerConnectionState) {
    const entry = this.peers.get(peerId)
    if (!entry || entry.peer !== peer) return
    logEvent(`${peerLabel(peerId)} ${state}`)
    entry.media = mediaStateOf(state)
    entry.cancelDisconnectTimer?.()
    if (state === 'connected' && !entry.everConnected) {
      entry.everConnected = true
      this.notify({ type: 'first-connection', name: entry.name })
    }
    if (state === 'failed') {
      // One side restarts ICE; perfect negotiation sorts out the rest.
      if (!peer.polite) peer.restartIce()
      this.notify({ type: 'media-failed', name: entry.name })
    }
    if (state === 'disconnected') {
      entry.cancelDisconnectTimer = after(4000, () => {
        if (entry.media !== 'reconnecting' || peer.polite) return
        logEvent(`${peerLabel(peerId)} ice restart (still disconnected)`)
        peer.restartIce()
      })
    }
    this.updatePlans()
    this.emit()
  }

  private disposePeer(entry: PeerEntry) {
    entry.cancelDisconnectTimer?.()
    entry.peer.close()
  }

  /**
   * Make sure exactly the screen we're looking at is flowing to us: tell every sharer whether
   * we're watching them, and pick a sensible screen automatically when ours went away.
   */
  private syncWatching() {
    const sharers = [...this.peers.entries()].filter(([, entry]) => entry.stream).sort(([, a], [, b]) => a.order - b.order)
    const current = this.watching
    const stillThere = current === 'self' ? Boolean(this.local) : sharers.some(([id]) => id === current)
    const autoSelf = current === 'self' && !this.pinned && sharers.length > 0
    if (!stillThere || autoSelf) {
      this.pinned = false
      this.watching = sharers[0]?.[0] ?? (this.local ? 'self' : undefined)
    }
    for (const [id, entry] of this.peers) {
      if (!entry.stream) continue
      const want = this.watching === id
      if (entry.sentWatch === want) continue
      entry.sentWatch = want
      this.signaling?.send({ type: 'watch', to: id, watching: want })
    }
  }

  /** Recompute each friend's send plan: paused if unwatched, budget split across real viewers. */
  private updatePlans() {
    const local = this.local
    if (!local) return
    const viewers = [...this.peers.values()].filter((entry) => entry.watchingMe && entry.media !== 'failed')
    const bitrate = perViewerBitrate(this.quality, viewers.length)
    const scale = scaleDownFactor(this.quality, local.width, local.height)
    this.peers.forEach((entry) => void entry.peer.setPlan({
      active: entry.watchingMe,
      videoBitrate: bitrate,
      frameRate: this.quality.frameRate,
      scaleDownBy: scale,
    }))
  }

  private async collectStats() {
    if (this.closed) return
    const before = this.local ? `${this.local.width}x${this.local.height}` : ''
    this.refreshLocalSettings()
    if (this.local && `${this.local.width}x${this.local.height}` !== before) this.updatePlans()
    await Promise.all([...this.peers.values()].map(async (entry) => {
      if (entry.media === 'failed') return
      try { entry.stats = await entry.peer.readStats() } catch { entry.stats = undefined }
    }))
    if (!this.closed) this.emit()
  }

  // ---- output ------------------------------------------------------------------------------

  private snapshot(): RoomSnapshot {
    const peers = [...this.peers.entries()].sort(([, a], [, b]) => a.order - b.order).map(([id, entry]): PeerView => ({
      id,
      name: entry.name,
      media: entry.media,
      stream: entry.stream,
      watchingMe: entry.watchingMe,
      receivingMe: Boolean(this.local && entry.watchingMe && entry.media === 'connected' && entry.stats?.sending?.flowing),
      stats: entry.stats,
    }))
    return {
      signaling: this.state,
      retryInSeconds: this.retryInSeconds,
      max: this.max,
      locked: this.locked,
      peers,
      local: this.local ? { ...this.local } : undefined,
      quality: this.quality,
      watching: this.watching,
    }
  }

  private emit() {
    if (this.closed) return
    const snapshot = this.snapshot()
    this.listeners.forEach((listener) => listener(snapshot))
  }

  private notify(event: RoomEvent) {
    this.eventListeners.forEach((listener) => listener(event))
  }
}
