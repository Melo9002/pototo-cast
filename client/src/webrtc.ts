import type { SignalMessage } from './signaling'

function configuredIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }]
  const turnUrls = (import.meta.env.VITE_TURN_URLS ?? '').split(',').map((url) => url.trim()).filter(Boolean)
  if (turnUrls.length) {
    servers.push({ urls: turnUrls, username: import.meta.env.VITE_TURN_USERNAME, credential: import.meta.env.VITE_TURN_CREDENTIAL })
  }
  return servers
}

// Generous limits so fast-moving gameplay stays readable on a decent connection.
const videoEncoding: RTCRtpEncodingParameters = { maxBitrate: 8_000_000, maxFramerate: 60 }
const audioEncoding: RTCRtpEncodingParameters = { maxBitrate: 128_000 }

/**
 * One WebRTC connection between the two people in a room. Either side may add or remove
 * a screen at any time; renegotiation uses the "perfect negotiation" pattern so both
 * people can start sharing at the same moment without their offers colliding.
 */
export class ScreenPeer {
  readonly connection: RTCPeerConnection
  private makingOffer = false
  private ignoreOffer = false
  private pendingIce: RTCIceCandidateInit[] = []
  private senders: RTCRtpSender[] = []

  constructor(
    private readonly polite: boolean,
    private readonly send: (message: SignalMessage) => void,
    onTrack: (stream: MediaStream) => void,
    onStateChange: (state: RTCPeerConnectionState) => void,
  ) {
    const connection = new RTCPeerConnection({ iceServers: configuredIceServers() })
    this.connection = connection
    connection.ontrack = (event) => onTrack(event.streams[0] ?? new MediaStream([event.track]))
    connection.onicecandidate = ({ candidate }) => {
      if (candidate) send({ type: 'ice-candidate', candidate: candidate.toJSON() })
    }
    connection.onconnectionstatechange = () => onStateChange(connection.connectionState)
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

  /** Replace whatever this side is sending with `stream`, or stop sending when undefined. */
  setScreen(stream: MediaStream | undefined) {
    if (this.connection.connectionState === 'closed') return
    this.senders.forEach((sender) => this.connection.removeTrack(sender))
    this.senders = []
    stream?.getTracks().forEach((track) => {
      const transceiver = this.connection.addTransceiver(track, {
        direction: 'sendrecv',
        streams: [stream],
        sendEncodings: [track.kind === 'video' ? videoEncoding : audioEncoding],
      })
      this.senders.push(transceiver.sender)
    })
  }

  async handleDescription(description: RTCSessionDescriptionInit) {
    const connection = this.connection
    const collision = description.type === 'offer' && (this.makingOffer || connection.signalingState !== 'stable')
    this.ignoreOffer = !this.polite && collision
    if (this.ignoreOffer) return
    await connection.setRemoteDescription(description)
    for (const candidate of this.pendingIce.splice(0)) await this.addCandidate(candidate)
    if (description.type === 'offer') {
      await connection.setLocalDescription()
      if (connection.localDescription) this.send({ type: 'description', description: connection.localDescription.toJSON() })
    }
  }

  async handleCandidate(candidate: RTCIceCandidateInit) {
    if (!this.connection.remoteDescription) { this.pendingIce.push(candidate); return }
    await this.addCandidate(candidate)
  }

  private async addCandidate(candidate: RTCIceCandidateInit) {
    try {
      await this.connection.addIceCandidate(candidate)
    } catch (error) {
      if (!this.ignoreOffer) throw error
    }
  }

  /** Each viewer gets its own copy of the stream, so the budget shrinks as the room grows. */
  async setMaxVideoBitrate(bitsPerSecond: number) {
    for (const sender of this.senders) {
      if (sender.track?.kind !== 'video') continue
      const parameters = sender.getParameters()
      if (!parameters.encodings?.length) continue
      parameters.encodings.forEach((encoding) => { encoding.maxBitrate = bitsPerSecond })
      await sender.setParameters(parameters).catch(() => {})
    }
  }

  close() {
    this.connection.onnegotiationneeded = null
    this.connection.close()
  }
}
