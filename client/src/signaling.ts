/** `to` addresses one friend; the server stamps relayed messages with `from`. */
type Routed = { to?: string; from?: string }

export type SignalMessage =
  | { type: 'join'; roomId: string }
  | { type: 'joined'; id: string; max: number; locked?: boolean }
  | { type: 'peer-ready'; peerId: string; polite: boolean }
  | ({ type: 'description'; description: RTCSessionDescriptionInit } & Routed)
  | ({ type: 'ice-candidate'; candidate: RTCIceCandidateInit } & Routed)
  | ({ type: 'hello'; name: string } & Routed)
  /** "I am (or am not) watching your screen right now", so the sharer can pause unwatched copies. */
  | ({ type: 'watch'; watching: boolean } & Routed)
  | ({ type: 'share-stopped' } & Routed)
  | { type: 'lock'; locked: boolean }
  | { type: 'room-state'; locked: boolean; by?: string }
  | { type: 'peer-left'; peerId: string }
  | { type: 'room-full'; max?: number }
  | { type: 'room-locked' }
  | { type: 'ping' }
  | { type: 'pong' }
  | { type: 'error'; message: string }

export class RoomFullError extends Error {
  constructor(readonly max?: number) { super('room-full') }
}

export class RoomLockedError extends Error {
  constructor() { super('room-locked') }
}

export class InvalidRoomError extends Error {
  constructor() { super('invalid-room') }
}

const joinTimeoutMs = 20_000
const heartbeatMs = 15_000

export class SignalingClient {
  private socket?: WebSocket
  private heartbeat?: ReturnType<typeof setInterval>
  private awaitingPong = false

  connect(url: string, roomId: string, onMessage: (message: SignalMessage) => void, onDisconnect: () => void) {
    return new Promise<Extract<SignalMessage, { type: 'joined' }>>((resolve, reject) => {
      const socket = new WebSocket(url)
      this.socket = socket
      let joined = false
      const fail = (error: Error) => {
        clearTimeout(timeout)
        this.stopHeartbeat()
        if (this.socket === socket) this.socket = undefined
        reject(error)
        socket.close()
      }
      const timeout = setTimeout(() => fail(new Error('timeout')), joinTimeoutMs)
      socket.onopen = () => socket.send(JSON.stringify({ type: 'join', roomId }))
      socket.onmessage = (event) => {
        let message: SignalMessage
        try { message = JSON.parse(event.data) as SignalMessage } catch { return }
        if (message.type === 'pong') { this.awaitingPong = false; return }
        if (!joined) {
          if (message.type === 'joined') {
            joined = true
            clearTimeout(timeout)
            this.startHeartbeat(socket)
            resolve(message)
            return
          }
          if (message.type === 'room-full') { fail(new RoomFullError(message.max)); return }
          if (message.type === 'room-locked') { fail(new RoomLockedError()); return }
          if (message.type === 'error') { fail(message.message === 'Invalid room ID.' ? new InvalidRoomError() : new Error(message.message)); return }
        }
        onMessage(message)
      }
      socket.onerror = () => { if (!joined) fail(new Error('unreachable')) }
      socket.onclose = () => {
        this.stopHeartbeat()
        if (this.socket !== socket) return
        this.socket = undefined
        if (joined) onDisconnect()
        else fail(new Error('closed'))
      }
    })
  }

  /**
   * The server pings us too, but a sleeping laptop or a dead Wi-Fi can leave a socket that
   * looks open and isn't. If our own ping goes unanswered, drop it and let the room reconnect.
   */
  private startHeartbeat(socket: WebSocket) {
    this.stopHeartbeat()
    this.awaitingPong = false
    this.heartbeat = setInterval(() => this.checkAlive(socket), heartbeatMs)
  }

  /** Probe right away (after the tab wakes up or the network comes back). */
  probe() {
    const socket = this.socket
    if (!socket) return
    if (socket.readyState !== WebSocket.OPEN) { socket.close(); return }
    this.awaitingPong = true
    socket.send(JSON.stringify({ type: 'ping' }))
    setTimeout(() => { if (this.socket === socket && this.awaitingPong) socket.close() }, 5000)
  }

  private checkAlive(socket: WebSocket) {
    if (this.awaitingPong) { socket.close(); return }
    this.awaitingPong = true
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'ping' }))
  }

  private stopHeartbeat() {
    clearInterval(this.heartbeat)
    this.heartbeat = undefined
  }

  send(message: SignalMessage) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message))
  }

  close() {
    this.stopHeartbeat()
    const socket = this.socket
    this.socket = undefined
    socket?.close()
  }
}

/** Free hosts (like Render's) sleep when idle; a plain HTTP request starts waking them early. */
export function wakeSignalingServer(url: string) {
  try {
    const health = new URL(url)
    health.protocol = health.protocol === 'wss:' ? 'https:' : 'http:'
    health.pathname = '/health'
    void fetch(health, { mode: 'no-cors', cache: 'no-store' }).catch(() => {})
  } catch { /* an invalid URL is reported when the socket fails */ }
}
