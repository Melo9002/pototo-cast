import { RoomFullError, SignalingClient, wakeSignalingServer, type SignalMessage } from './signaling'
import { ScreenPeer } from './webrtc'

export interface Friend { peerId: string; name: string; sharing: boolean }
export interface RemoteShare { peerId: string; name: string; stream: MediaStream }

export interface RoomEvents {
  status(text: string): void
  /** True only while this browser is actually in the room on the server. */
  connected(online: boolean): void
  friends(friends: Friend[]): void
  shares(shares: RemoteShare[]): void
  localStream(stream: MediaStream | undefined): void
}

type PeerEntry = { peer: ScreenPeer; name: string; order: number; stream?: MediaStream }

const retryDelaysMs = [1000, 2000, 4000, 8000, 15000]
const maxNameLength = 24

/** Split an upload budget across viewers: 8 Mbps for one friend, never below 2.5 Mbps. */
function videoBitrateFor(viewers: number) {
  return Math.round(Math.max(2_500_000, Math.min(8_000_000, 12_000_000 / Math.max(viewers, 1))))
}

export function cleanName(name: string) {
  return name.replace(/\s+/g, ' ').trim().slice(0, maxNameLength)
}

/**
 * Everything about being in a room: the signaling socket (with automatic reconnects),
 * one WebRTC connection per friend, and this person's own screen. Everyone is equal;
 * anyone can share, watch, or both.
 */
export class Room {
  private signaling?: SignalingClient
  private peers = new Map<string, PeerEntry>()
  private screen?: MediaStream
  private hasJoined = false
  private online = false
  private closed = false
  private retries = 0
  private joinCounter = 0
  private retryTimer?: ReturnType<typeof setTimeout>

  constructor(readonly id: string, private readonly url: string, private name: string, private readonly events: RoomEvents) {}

  start() {
    wakeSignalingServer(this.url)
    void this.connect()
  }

  setName(name: string) {
    this.name = cleanName(name) || 'Friend'
    this.peers.forEach((_, peerId) => this.signaling?.send({ type: 'hello', to: peerId, name: this.name }))
  }

  async shareScreen() {
    // Screen/tab/system sound only. The microphone is never requested; voice stays on Discord.
    const options = {
      video: { frameRate: { ideal: 60, max: 60 } },
      // Voice-call processing makes game sound and music worse, so switch it all off.
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
      systemAudio: 'include',
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'include',
    }
    const stream = await navigator.mediaDevices.getDisplayMedia(options as DisplayMediaStreamOptions)
    if (this.closed) { stream.getTracks().forEach((track) => track.stop()); return }
    const [video] = stream.getVideoTracks()
    // Games are about motion: prefer a smooth frame rate over pixel-perfect stills.
    if (video && 'contentHint' in video) video.contentHint = 'motion'
    stream.getAudioTracks().forEach((track) => { if ('contentHint' in track) track.contentHint = 'music' })
    video?.addEventListener('ended', () => { if (this.screen === stream) this.stopSharing() })
    this.screen?.getTracks().forEach((track) => track.stop())
    this.screen = stream
    this.peers.forEach(({ peer }) => peer.setScreen(stream))
    this.tuneBitrate()
    this.events.localStream(stream)
    this.report()
  }

  stopSharing() {
    if (!this.screen) return
    this.screen.getTracks().forEach((track) => track.stop())
    this.screen = undefined
    this.peers.forEach(({ peer }) => peer.setScreen(undefined))
    this.signaling?.send({ type: 'share-stopped' })
    this.events.localStream(undefined)
    this.report()
  }

  leave() {
    this.closed = true
    clearTimeout(this.retryTimer)
    this.screen?.getTracks().forEach((track) => track.stop())
    this.screen = undefined
    this.closeAllPeers()
    this.signaling?.close()
    this.signaling = undefined
  }

  private setOnline(online: boolean) {
    if (this.online === online) return
    this.online = online
    this.events.connected(online)
  }

  private async connect() {
    if (this.closed) return
    const client = new SignalingClient()
    this.signaling = client
    if (this.retries === 0) this.events.status(this.hasJoined ? 'Reconnecting to the room…' : 'Connecting to the room…')
    try {
      await client.connect(this.url, this.id, (message) => this.onSignal(message), () => this.onDisconnect(client))
    } catch (error) {
      if (this.closed || this.signaling !== client) return
      this.signaling = undefined
      // A fresh visitor finding a full room should be told so. After a reconnect the
      // "full" room is usually our own stale socket that the server has not dropped yet.
      if (error instanceof RoomFullError && !this.hasJoined) {
        this.events.status(`${error.message} Ask for a new link.`)
        return
      }
      this.scheduleReconnect()
      return
    }
    if (this.closed) { client.close(); return }
    this.hasJoined = true
    this.retries = 0
    this.setOnline(true)
    this.report()
  }

  private scheduleReconnect() {
    this.setOnline(false)
    const delay = retryDelaysMs[Math.min(this.retries, retryDelaysMs.length - 1)]
    this.retries += 1
    const seconds = Math.round(delay / 1000)
    this.events.status(`Can’t reach the PototoCast server yet. It may be waking up, so trying again in ${seconds}s…`)
    if (this.retries === 1) wakeSignalingServer(this.url)
    this.retryTimer = setTimeout(() => void this.connect(), delay)
  }

  private onDisconnect(client: SignalingClient) {
    if (this.closed || this.signaling !== client) return
    this.signaling = undefined
    // The server tells everyone we left; we'll be reintroduced to whoever is still here.
    this.closeAllPeers()
    this.scheduleReconnect()
  }

  private onSignal(message: SignalMessage) {
    void this.handleSignal(message).catch((error) => {
      console.warn('Signal handling failed', error)
      this.events.status('Something went wrong connecting to a friend. Try leaving and rejoining the room.')
    })
  }

  private async handleSignal(message: SignalMessage) {
    switch (message.type) {
      case 'peer-ready': {
        const { peerId } = message
        this.closePeer(peerId)
        const peer = new ScreenPeer(
          message.polite,
          (signal) => this.signaling?.send({ ...signal, to: peerId } as SignalMessage),
          (stream) => this.setRemote(peerId, stream),
          (state) => this.onPeerState(peerId, peer, state),
        )
        this.peers.set(peerId, { peer, name: 'Friend', order: ++this.joinCounter })
        this.signaling?.send({ type: 'hello', to: peerId, name: this.name })
        if (this.screen) peer.setScreen(this.screen)
        this.tuneBitrate()
        this.emit()
        return
      }
      case 'description': await this.entry(message.from)?.peer.handleDescription(message.description); return
      case 'ice-candidate': await this.entry(message.from)?.peer.handleCandidate(message.candidate); return
      case 'hello': {
        const entry = this.entry(message.from)
        if (entry) { entry.name = cleanName(String(message.name)) || 'Friend'; this.emit() }
        return
      }
      case 'share-stopped': {
        const entry = this.entry(message.from)
        if (entry) { entry.stream = undefined; this.emit() }
        return
      }
      case 'peer-left': {
        const name = this.peers.get(message.peerId)?.name
        this.closePeer(message.peerId)
        this.tuneBitrate()
        this.emit()
        if (name) this.events.status(`${name} left. They can come back with the same link.`)
        return
      }
      case 'error': this.events.status(message.message); return
    }
  }

  private entry(peerId: string | undefined) {
    return peerId ? this.peers.get(peerId) : undefined
  }

  private onPeerState(peerId: string, peer: ScreenPeer, state: RTCPeerConnectionState) {
    const entry = this.peers.get(peerId)
    if (entry?.peer !== peer) return
    if (state === 'failed') this.events.status(`Could not connect directly to ${entry.name}. Their network may need a TURN server (see the README).`)
    else if (state === 'connected') { void peer.setMaxVideoBitrate(videoBitrateFor(this.peers.size)); this.report() }
  }

  private setRemote(peerId: string, stream: MediaStream) {
    const entry = this.peers.get(peerId)
    if (!entry || entry.stream === stream) return
    entry.stream = stream
    this.emit()
  }

  private tuneBitrate() {
    const bitrate = videoBitrateFor(this.peers.size)
    this.peers.forEach(({ peer }) => void peer.setMaxVideoBitrate(bitrate))
  }

  private closePeer(peerId: string) {
    this.peers.get(peerId)?.peer.close()
    this.peers.delete(peerId)
  }

  private closeAllPeers() {
    this.peers.forEach(({ peer }) => peer.close())
    this.peers.clear()
    this.emit()
  }

  private emit() {
    const ordered = [...this.peers.entries()].sort(([, a], [, b]) => a.order - b.order)
    this.events.friends(ordered.map(([peerId, entry]) => ({ peerId, name: entry.name, sharing: Boolean(entry.stream) })))
    this.events.shares(ordered.flatMap(([peerId, entry]) => entry.stream ? [{ peerId, name: entry.name, stream: entry.stream }] : []))
    this.report()
  }

  /** Describe the current situation in one friendly line. */
  private report() {
    if (!this.hasJoined || this.closed || !this.online) return
    const friends = this.peers.size
    const sharers = [...this.peers.values()].filter((entry) => entry.stream).length
    const sharing = Boolean(this.screen)
    if (friends === 0) {
      this.events.status(sharing ? 'You’re live, but nobody’s here yet. Send the invite link!' : 'Room ready. Send the invite link to your friends.')
    } else if (sharing) {
      const watchers = `${friends} friend${friends === 1 ? '' : 's'} can see your screen.`
      const also = sharers > 1 ? ' Others are sharing too. Pick whose screen to watch.' : sharers ? ' You’re watching theirs, too.' : ''
      this.events.status(watchers + also)
    } else if (sharers) {
      this.events.status(sharers > 1 ? 'Several friends are sharing. Pick whose screen to watch.' : 'Watching your friend’s screen. Share yours too, if you like.')
    } else {
      this.events.status(`${friends} friend${friends === 1 ? ' is' : 's are'} here! Anyone can share a screen.`)
    }
  }
}
