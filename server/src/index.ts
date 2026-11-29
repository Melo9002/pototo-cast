import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { WebSocketServer, WebSocket } from 'ws'

type Client = WebSocket & { id: string; roomId?: string; alive?: boolean }

const port = Number(process.env.PORT ?? 8787)
/** You plus five friends. Every sharer uploads one copy per viewer, so keep rooms small. */
const maxRoomSize = Number(process.env.MAX_ROOM_SIZE ?? 6)
const roomIdPattern = /^[A-Za-z0-9_-]{1,64}$/
const directed = new Set(['description', 'ice-candidate', 'hello'])
const broadcast = new Set(['share-stopped'])
const heartbeatMs = 25_000
const rooms = new Map<string, Map<string, Client>>()

// Plain HTTP answers health checks (and wakes sleeping free hosts); WebSockets do the signaling.
const http = createServer((request, response) => {
  const healthy = request.url === '/' || request.url?.startsWith('/health')
  response.writeHead(healthy ? 200 : 404, { 'content-type': 'text/plain', 'access-control-allow-origin': '*' })
  response.end(healthy ? 'PototoCast signaling is awake 🥔\n' : 'Not found\n')
})
const wss = new WebSocketServer({ server: http, maxPayload: 65536 })

function send(client: Client, message: unknown) {
  if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(message))
}

function leave(client: Client) {
  const roomId = client.roomId
  if (!roomId) return
  const room = rooms.get(roomId)
  room?.delete(client.id)
  room?.forEach((peer) => send(peer, { type: 'peer-left', peerId: client.id }))
  if (room?.size === 0) rooms.delete(roomId)
  client.roomId = undefined
}

wss.on('connection', (socket) => {
  const client = socket as Client
  client.id = randomUUID().slice(0, 8)
  client.alive = true
  client.on('pong', () => { client.alive = true })
  client.on('message', (raw) => {
    let message: { type?: unknown; roomId?: unknown; to?: unknown }
    try { message = JSON.parse(raw.toString()) } catch { send(client, { type: 'error', message: 'Invalid message.' }); return }
    if (!message || typeof message !== 'object') { send(client, { type: 'error', message: 'Invalid message.' }); return }
    if (message.type === 'join') {
      const roomId = typeof message.roomId === 'string' ? message.roomId.trim() : ''
      if (!roomIdPattern.test(roomId)) { send(client, { type: 'error', message: 'Invalid room ID.' }); return }
      leave(client)
      const room = rooms.get(roomId) ?? new Map<string, Client>()
      if (room.size >= maxRoomSize) { send(client, { type: 'room-full', max: maxRoomSize }); return }
      rooms.set(roomId, room)
      client.roomId = roomId
      send(client, { type: 'joined', id: client.id, max: maxRoomSize })
      // Introduce the newcomer to everyone. The newcomer is "polite": if both sides
      // offer at the same moment, it yields to whoever was already here.
      room.forEach((peer) => {
        send(peer, { type: 'peer-ready', peerId: client.id, polite: false })
        send(client, { type: 'peer-ready', peerId: peer.id, polite: true })
      })
      room.set(client.id, client)
      return
    }
    if (typeof message.type !== 'string') return
    const room = client.roomId ? rooms.get(client.roomId) : undefined
    if (directed.has(message.type) || broadcast.has(message.type)) {
      if (!room) { send(client, { type: 'error', message: 'Join a room first.' }); return }
    } else return
    const relayed = { ...message, from: client.id }
    if (directed.has(message.type)) {
      const target = typeof message.to === 'string' ? room.get(message.to) : undefined
      if (target && target !== client) send(target, relayed)
      return
    }
    room.forEach((peer) => { if (peer !== client) send(peer, relayed) })
  })
  client.on('close', () => leave(client))
})

// Drop connections that vanished without saying goodbye (closed laptops, lost Wi-Fi),
// and keep idle sockets busy enough that hosting proxies don't cut them.
const heartbeat = setInterval(() => {
  wss.clients.forEach((socket) => {
    const client = socket as Client
    if (!client.alive) { leave(client); client.terminate(); return }
    client.alive = false
    client.ping()
  })
}, heartbeatMs)
wss.on('close', () => clearInterval(heartbeat))

http.listen(port, () => console.log(`PototoCast signaling server listening on port ${port}`))
