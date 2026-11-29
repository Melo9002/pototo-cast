export type SignalMessage =
  | { type: 'join'; roomId: string }
  | { type: 'joined' }
  | { type: 'peer-ready'; polite: boolean }
  | { type: 'description'; description: RTCSessionDescriptionInit }
  | { type: 'ice-candidate'; candidate: RTCIceCandidateInit }
  | { type: 'share-stopped' }
  | { type: 'peer-left' }
  | { type: 'room-full' }
  | { type: 'error'; message: string }

export class RoomFullError extends Error {
  constructor() { super('This room already has two people.') }
}

const joinTimeoutMs = 20_000

export class SignalingClient {
  private socket?: WebSocket

  connect(url: string, roomId: string, onMessage: (message: SignalMessage) => void, onDisconnect: () => void) {
    return new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(url)
      this.socket = socket
      let joined = false
      const fail = (error: Error) => {
        clearTimeout(timeout)
        if (this.socket === socket) this.socket = undefined
        reject(error)
        socket.close()
      }
      const timeout = setTimeout(() => fail(new Error('The signaling server took too long to answer.')), joinTimeoutMs)
      socket.onopen = () => socket.send(JSON.stringify({ type: 'join', roomId }))
      socket.onmessage = (event) => {
        let message: SignalMessage
        try { message = JSON.parse(event.data) as SignalMessage } catch { return }
        if (!joined) {
          if (message.type === 'joined') { joined = true; clearTimeout(timeout); resolve(); return }
          if (message.type === 'room-full') { fail(new RoomFullError()); return }
          if (message.type === 'error') { fail(new Error(message.message)); return }
        }
        onMessage(message)
      }
      socket.onerror = () => { if (!joined) fail(new Error('Could not reach the signaling server.')) }
      socket.onclose = () => {
        if (this.socket !== socket) return
        this.socket = undefined
        if (joined) onDisconnect()
        else fail(new Error('Could not join the room.'))
      }
    })
  }

  send(message: SignalMessage) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message))
  }

  close() { const socket = this.socket; this.socket = undefined; socket?.close() }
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
