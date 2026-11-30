import type { SignalMessage } from './signaling'
import { audioBitrate } from './quality'
import { StatsReader } from './stats'

function configuredIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }]
  const turnUrls = (import.meta.env.VITE_TURN_URLS ?? '').split(',').map((url) => url.trim()).filter(Boolean)
  if (turnUrls.length) {
    servers.push({ urls: turnUrls, username: import.meta.env.VITE_TURN_USERNAME, credential: import.meta.env.VITE_TURN_CREDENTIAL })
  }
  return servers
}

export const hasTurn = Boolean(import.meta.env.VITE_TURN_URLS)

/** What this side wants its outgoing screen to look like for this particular friend. */
export interface SendPlan {
  /** False when the friend isn't watching us: the encoder pauses and nothing is uploaded. */
  active: boolean
  videoBitrate: number
  frameRate: number
  scaleDownBy: number
}

type Kind = 'video' | 'audio'

/**
 * One WebRTC connection to one friend. Either side may add, switch or remove a screen at
 * any time. Each side keeps at most one outgoing video and one outgoing audio transceiver
 * and swaps tracks with replaceTrack, so switching screens neither renegotiates nor piles
 * up transceivers. Offer collisions are resolved with the "perfect negotiation" pattern.
 */
export class ScreenPeer {
  readonly connection: RTCPeerConnection
  private makingOffer = false
  private ignoreOffer = false
  private pendingIce: RTCIceCandidateInit[] = []
  private transceivers: Partial<Record<Kind, RTCRtpTransceiver>> = {}
  private plan: SendPlan = { active: true, videoBitrate: 4_000_000, frameRate: 60, scaleDownBy: 1 }
  private readonly stats = new StatsReader()
  private closed = false
  /** Incoming descriptions and candidates are handled strictly one after another. */
  private inbox: Promise<unknown> = Promise.resolve()
  /**
   * The newcomer ("polite") side never opens the first negotiation: it waits until the
   * existing member's opening offer is answered. Two opening offers crossing each other
   * forces a rollback, and after one Chromium may never gather network candidates again.
   */
  private ready: Promise<void>
  private markReady: () => void = () => {}

  constructor(
    readonly polite: boolean,
    private readonly send: (message: SignalMessage) => void,
    onTrack: (stream: MediaStream) => void,
    onStateChange: (state: RTCPeerConnectionState) => void,
  ) {
    const connection = new RTCPeerConnection({ iceServers: configuredIceServers() })
    this.connection = connection
    this.ready = polite ? new Promise((resolve) => { this.markReady = resolve }) : Promise.resolve()
    // Safety valve: if the opening offer never comes, start negotiating ourselves.
    if (polite) setTimeout(() => this.markReady(), 8000)
    connection.ontrack = (event) => onTrack(event.streams[0] ?? new MediaStream([event.track]))
    connection.onicecandidate = ({ candidate }) => {
      if (candidate) send({ type: 'ice-candidate', candidate: candidate.toJSON() })
    }
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === 'connected') void this.applyPlan()
      onStateChange(connection.connectionState)
    }
    connection.onsignalingstatechange = () => {
      // Encodings can only be tuned once a negotiation settles.
      if (connection.signalingState === 'stable') void this.applyPlan()
    }
    connection.onnegotiationneeded = async () => {
      try {
        this.makingOffer = true
        await connection.setLocalDescription()
        if (connection.localDescription) send({ type: 'description', description: connection.localDescription.toJSON() })
      } catch (error) {
        console.warn('Could not renegotiate', error)
      } finally {
        this.makingOffer = false
      }
    }
  }

  get isSending() {
    return Boolean(this.transceivers.video?.sender.track)
  }

  /** Send `stream` to this friend, or stop sending when undefined. */
  async setScreen(stream: MediaStream | undefined) {
    await this.ready
    if (this.closed) return
    await this.setTrack('video', stream?.getVideoTracks()[0] ?? null, stream)
    await this.setTrack('audio', stream?.getAudioTracks()[0] ?? null, stream)
    await this.applyPlan()
  }

  private async setTrack(kind: Kind, track: MediaStreamTrack | null, stream: MediaStream | undefined) {
    const existing = this.transceivers[kind]
    if (!existing) {
      if (!track || !stream) return
      this.transceivers[kind] = this.connection.addTransceiver(track, {
        direction: 'sendonly',
        streams: [stream],
        sendEncodings: [kind === 'video'
          ? { maxBitrate: this.plan.videoBitrate, maxFramerate: this.plan.frameRate, scaleResolutionDownBy: this.plan.scaleDownBy, active: this.plan.active }
          : { maxBitrate: audioBitrate, active: this.plan.active }],
      })
      return
    }
    await existing.sender.replaceTrack(track)
    // Going from "nothing" to "something" (or back) is a real change the other side must hear about.
    const direction: RTCRtpTransceiverDirection = track ? 'sendonly' : 'inactive'
    if (existing.direction !== direction) existing.direction = direction
  }

  /** Update bitrate, frame rate, scaling or pause state without renegotiating. */
  async setPlan(plan: SendPlan) {
    this.plan = plan
    await this.applyPlan()
  }

  private async applyPlan() {
    if (this.closed || this.connection.signalingState !== 'stable') return
    for (const kind of ['video', 'audio'] as const) {
      const sender = this.transceivers[kind]?.sender
      if (!sender) continue
      const parameters = sender.getParameters()
      if (!parameters.encodings?.length) continue
      for (const encoding of parameters.encodings) {
        encoding.active = this.plan.active
        if (kind === 'video') {
          encoding.maxBitrate = this.plan.videoBitrate
          encoding.maxFramerate = this.plan.frameRate
          encoding.scaleResolutionDownBy = this.plan.scaleDownBy
        } else {
          encoding.maxBitrate = audioBitrate
        }
      }
      if (kind === 'video') {
        // At 60 fps keep motion smooth and let resolution give; at 30 fps let the browser balance.
        (parameters as RTCRtpSendParameters & { degradationPreference?: string }).degradationPreference = this.plan.frameRate >= 60 ? 'maintain-framerate' : 'balanced'
      }
      try {
        await sender.setParameters(parameters)
      } catch {
        // Some browsers reject degradationPreference or a mid-negotiation change; retry without it next time.
        try {
          const fresh = sender.getParameters()
          fresh.encodings?.forEach((encoding) => { encoding.active = this.plan.active; if (kind === 'video') { encoding.maxBitrate = this.plan.videoBitrate; encoding.maxFramerate = this.plan.frameRate; encoding.scaleResolutionDownBy = this.plan.scaleDownBy } })
          await sender.setParameters(fresh)
        } catch { /* left as negotiated; the next plan change tries again */ }
      }
    }
  }

  handleDescription(description: RTCSessionDescriptionInit) {
    return this.enqueue(() => this.applyDescription(description))
  }

  handleCandidate(candidate: RTCIceCandidateInit) {
    return this.enqueue(async () => {
      if (!this.connection.remoteDescription) { this.pendingIce.push(candidate); return }
      await this.addCandidate(candidate)
    })
  }

  private enqueue(task: () => Promise<void>) {
    const next = this.inbox.then(() => this.closed ? undefined : task())
    this.inbox = next.catch(() => {})
    return next
  }

  private async applyDescription(description: RTCSessionDescriptionInit) {
    const connection = this.connection
    const collision = description.type === 'offer' && (this.makingOffer || connection.signalingState !== 'stable')
    this.ignoreOffer = !this.polite && collision
    if (this.ignoreOffer) return
    await connection.setRemoteDescription(description)
    for (const candidate of this.pendingIce.splice(0)) await this.addCandidate(candidate)
    if (description.type === 'offer') {
      await connection.setLocalDescription()
      if (connection.localDescription) this.send({ type: 'description', description: connection.localDescription.toJSON() })
      this.markReady()
    }
  }

  private async addCandidate(candidate: RTCIceCandidateInit) {
    try {
      await this.connection.addIceCandidate(candidate)
    } catch (error) {
      if (!this.ignoreOffer) throw error
    }
  }

  /** Ask for fresh network routes after a failure (Wi-Fi change, laptop wake-up). */
  restartIce() {
    if (!this.closed) this.connection.restartIce()
  }

  readStats() {
    return this.stats.read(this.connection)
  }

  close() {
    this.closed = true
    this.connection.onnegotiationneeded = null
    this.connection.ontrack = null
    this.connection.onicecandidate = null
    this.connection.onconnectionstatechange = null
    this.connection.onsignalingstatechange = null
    this.connection.close()
  }
}
