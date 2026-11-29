import { RoomFullError, SignalingClient, wakeSignalingServer, type SignalMessage } from './signaling'
import { ScreenPeer } from './webrtc'

export interface RoomEvents {
  status(text: string): void
  remoteStream(stream: MediaStream | undefined): void
  localStream(stream: MediaStream | undefined): void
  friend(present: boolean): void
}

const retryDelaysMs = [1000, 2000, 4000, 8000, 15000]

/**
 * Everything about being in a room: the signaling socket (with automatic reconnects),
 * the WebRTC connection to whoever else is here, and this person's own screen.
 * Both people are equal; either can share, watch, or do both at the same time.
 */
export class Room {
  private signaling?: SignalingClient
  private peer?: ScreenPeer
  private screen?: MediaStream
  private remote?: MediaStream
  private friendPresent = false
  private hasJoined = false
  private closed = false
  private retries = 0
  private retryTimer?: ReturnType<typeof setTimeout>

  constructor(readonly id: string, private readonly url: string, private readonly events: RoomEvents) {}

  get isSharing() { return Boolean(this.screen) }

  start() {
    wakeSignalingServer(this.url)
    void this.connect()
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
    this.peer?.setScreen(stream)
    this.events.localStream(stream)
    this.report()
  }

  stopSharing() {
    if (!this.screen) return
    this.screen.getTracks().forEach((track) => track.stop())
    this.screen = undefined
    this.peer?.setScreen(undefined)
    this.signaling?.send({ type: 'share-stopped' })
    this.events.localStream(undefined)
    this.report()
  }

  leave() {
    this.closed = true
    clearTimeout(this.retryTimer)
    this.screen?.getTracks().forEach((track) => track.stop())
    this.screen = undefined
    this.closePeer()
    this.signaling?.close()
    this.signaling = undefined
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
        this.events.status('This room already has two people. Ask for a new link.')
        return
      }
      this.scheduleReconnect()
      return
    }
    if (this.closed) { client.close(); return }
    this.hasJoined = true
    this.retries = 0
    this.report()
  }

  private scheduleReconnect() {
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
    // Keep the video connection alive; it may well survive a signaling hiccup.
    this.scheduleReconnect()
  }

  private onSignal(message: SignalMessage) {
    void this.handleSignal(message).catch((error) => {
      console.warn('Signal handling failed', error)
      this.events.status('Something went wrong connecting to your friend. Try leaving and rejoining the room.')
    })
  }

  private async handleSignal(message: SignalMessage) {
    switch (message.type) {
      case 'peer-ready': {
        this.closePeer()
        const peer = new ScreenPeer(
          message.polite,
          (signal) => this.signaling?.send(signal),
          (stream) => this.setRemote(stream),
          (state) => this.onPeerState(peer, state),
        )
        this.peer = peer
        this.friendPresent = true
        this.events.friend(true)
        if (this.screen) peer.setScreen(this.screen)
        this.report()
        return
      }
      case 'description': await this.peer?.handleDescription(message.description); return
      case 'ice-candidate': await this.peer?.handleCandidate(message.candidate); return
      case 'share-stopped': this.setRemote(undefined); this.report(); return
      case 'peer-left':
        this.closePeer()
        this.friendPresent = false
        this.events.friend(false)
        this.events.status('Your friend left. They can come back with the same link.')
        return
      case 'error': this.events.status(message.message); return
    }
  }

  private onPeerState(peer: ScreenPeer, state: RTCPeerConnectionState) {
    if (peer !== this.peer) return
    if (state === 'failed') this.events.status('Could not connect directly to your friend. Their network may need a TURN server (see the README).')
    else if (state === 'connected') this.report()
  }

  private setRemote(stream: MediaStream | undefined) {
    if (stream === this.remote) return
    this.remote = stream
    this.events.remoteStream(stream)
  }

  private closePeer() {
    this.peer?.close()
    this.peer = undefined
    this.setRemote(undefined)
  }

  /** Describe the current situation in one friendly line. */
  private report() {
    if (!this.hasJoined || this.closed) return
    const watching = Boolean(this.remote)
    const sharing = Boolean(this.screen)
    if (!this.friendPresent) {
      this.events.status(sharing ? 'You’re live! Send the invite link so your friend can watch.' : 'Room ready. Send the invite link to a friend.')
    } else if (sharing && watching) {
      this.events.status('You’re both sharing. Enjoy the double feature!')
    } else if (sharing) {
      this.events.status('Your friend is here and your screen is live.')
    } else if (watching) {
      this.events.status('Watching your friend’s screen. Share yours too, if you like.')
    } else {
      this.events.status('Your friend is here! One of you can share a screen.')
    }
  }
}
