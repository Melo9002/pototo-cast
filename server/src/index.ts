import { createServer } from 'node:http'
import { WebSocketServer, WebSocket } from 'ws'

type Client = WebSocket & { roomId?: string; alive?: boolean }

const port = Number(process.env.PORT ?? 8787)
const roomIdPattern = /^[A-Za-z0-9_-]{1,64}$/
const relayed = new Set(['description', 'ice-candidate', 'share-stopped'])
const heartbeatMs = 25_000
const rooms = new Map<string, Set<Client>>()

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
  room?.delete(client)
  room?.forEach((peer) => send(peer, { type: 'peer-left' }))
  if (room?.size === 0) rooms.delete(roomId)
  client.roomId = undefined
}

wss.on('connection', (client: Client) => {
  client.alive = true
  client.on('pong', () => { client.alive = true })
  client.on('message', (raw) => {
    let message: { type?: unknown; roomId?: unknown }
    try { message = JSON.parse(raw.toString()) } catch { send(client, { type: 'error', message: 'Invalid message.' }); return }
    if (!message || typeof message !== 'object') { send(client, { type: 'error', message: 'Invalid message.' }); return }
    if (message.type === 'join') {
      const roomId = typeof message.roomId === 'string' ? message.roomId.trim() : ''
      if (!roomIdPattern.test(roomId)) { send(client, { type: 'error', message: 'Invalid room ID.' }); return }
      leave(client)
      const room = rooms.get(roomId) ?? new Set<Client>()
      if (room.size >= 2) { send(client, { type: 'room-full' }); return }
      rooms.set(roomId, room)
      room.add(client)
      client.roomId = roomId
      send(client, { type: 'joined' })
      // The newcomer is "polite": if both offer at once, it yields to the one already here.
      if (room.size === 2) room.forEach((peer) => send(peer, { type: 'peer-ready', polite: peer === client }))
      return
    }
    if (typeof message.type !== 'string' || !relayed.has(message.type)) return
    const room = client.roomId ? rooms.get(client.roomId) : undefined
    if (!room) { send(client, { type: 'error', message: 'Join a room first.' }); return }
    room.forEach((peer) => { if (peer !== client) send(peer, message) })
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
