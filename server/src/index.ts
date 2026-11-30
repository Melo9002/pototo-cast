import { createServer, type IncomingMessage } from 'node:http'
import { randomUUID } from 'node:crypto'
import { WebSocketServer, WebSocket } from 'ws'

/**
 * PototoCast signaling: a matchmaker that keeps rooms in memory and passes small connection
 * notes between browsers. It never sees video, keeps no history and forgets a room as soon
 * as everyone leaves.
 */

type Client = WebSocket & {
  id: string
  ip: string
  roomId?: string
  alive: boolean
  tokens: number
  lastRefill: number
  joinTimer?: ReturnType<typeof setTimeout>
}

type Room = { members: Map<string, Client>; locked: boolean }

const env = process.env
const port = Number(env.PORT ?? 8787)
/** You plus five friends. Every sharer uploads one copy per viewer, so keep rooms small. */
const maxRoomSize = Number(env.MAX_ROOM_SIZE ?? 6)
const maxRooms = Number(env.MAX_ROOMS ?? 2000)
const maxSocketsPerIp = Number(env.MAX_SOCKETS_PER_IP ?? 20)
/** Token bucket per socket: generous enough for an ICE candidate burst, not for a flood. */
const burst = Number(env.MESSAGE_BURST ?? 200)
const refillPerSecond = Number(env.MESSAGES_PER_SECOND ?? 50)
const allowedOrigins = (env.ALLOWED_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean)
/** Render and most hosts sit behind a proxy; trust its forwarded address only when told to. */
const trustProxy = env.TRUST_PROXY === '1' || Boolean(env.RENDER)
const heartbeatMs = Number(env.HEARTBEAT_MS ?? 25_000)
const joinWithinMs = 30_000

const roomIdPattern = /^[A-Za-z0-9_-]{1,64}$/
const peerIdPattern = /^[a-f0-9]{8}$/
const rooms = new Map<string, Room>()
const socketsPerIp = new Map<string, number>()

const http = createServer((request, response) => {
  const healthy = request.url === '/' || request.url?.startsWith('/health')
  response.writeHead(healthy ? 200 : 404, { 'content-type': 'text/plain; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store' })
  response.end(healthy ? 'PototoCast signaling is awake 🥔\n' : 'Not found\n')
})

const wss = new WebSocketServer({
  server: http,
  maxPayload: 64 * 1024,
  verifyClient: ({ origin }: { origin?: string }) => !allowedOrigins.length || (origin !== undefined && allowedOrigins.includes(origin)),
})

function clientIp(request: IncomingMessage) {
  const forwarded = trustProxy ? String(request.headers['x-forwarded-for'] ?? '').split(',')[0].trim() : ''
  return forwarded || request.socket.remoteAddress || 'unknown'
}

function send(client: Client, message: unknown) {
  if (client.readyState === WebSocket.OPEN) client.send(JSON.stringify(message))
}

function leave(client: Client) {
  const roomId = client.roomId
  if (!roomId) return
  const room = rooms.get(roomId)
  room?.members.delete(client.id)
  room?.members.forEach((peer) => send(peer, { type: 'peer-left', peerId: client.id }))
  // Empty rooms vanish, and so does their lock.
  if (room?.members.size === 0) rooms.delete(roomId)
  client.roomId = undefined
}

function allowMessage(client: Client) {
  const now = Date.now()
  client.tokens = Math.min(burst, client.tokens + (now - client.lastRefill) / 1000 * refillPerSecond)
  client.lastRefill = now
  if (client.tokens < 1) return false
  client.tokens -= 1
  return true
}

const isString = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max

/** Rebuild relayed messages from known fields only, so nothing unexpected passes through. */
function sanitize(message: Record<string, unknown>): Record<string, unknown> | undefined {
  switch (message.type) {
    case 'description': {
      const description = message.description as Record<string, unknown> | undefined
      if (!description || !['offer', 'answer', 'pranswer', 'rollback'].includes(String(description.type))) return undefined
      if (description.sdp !== undefined && !isString(description.sdp, 60_000)) return undefined
      return { type: 'description', description: { type: description.type, sdp: description.sdp } }
    }
    case 'ice-candidate': {
      const candidate = message.candidate as Record<string, unknown> | undefined
      if (!candidate || !isString(candidate.candidate, 2048)) return undefined
      return {
        type: 'ice-candidate',
        candidate: {
          candidate: candidate.candidate,
          sdpMid: isString(candidate.sdpMid, 64) ? candidate.sdpMid : null,
          sdpMLineIndex: typeof candidate.sdpMLineIndex === 'number' ? candidate.sdpMLineIndex : null,
          usernameFragment: isString(candidate.usernameFragment, 256) ? candidate.usernameFragment : null,
        },
      }
    }
    case 'hello':
      return isString(message.name, 64) ? { type: 'hello', name: message.name.slice(0, 24) } : undefined
    case 'watch':
      return typeof message.watching === 'boolean' ? { type: 'watch', watching: message.watching } : undefined
    case 'share-stopped':
      return { type: 'share-stopped' }
    default:
      return undefined
  }
}

const directed = new Set(['description', 'ice-candidate', 'hello', 'watch'])
const broadcast = new Set(['share-stopped'])

wss.on('connection', (socket, request) => {
  const client = socket as Client
  client.id = randomUUID().replaceAll('-', '').slice(0, 8)
  client.ip = clientIp(request)
  client.alive = true
  client.tokens = burst
  client.lastRefill = Date.now()

  const open = (socketsPerIp.get(client.ip) ?? 0) + 1
  socketsPerIp.set(client.ip, open)
  if (open > maxSocketsPerIp) { send(client, { type: 'error', message: 'Too many connections.' }); client.close(1008, 'too many connections'); }
  // Sockets that never join a room are just taking up space.
  client.joinTimer = setTimeout(() => { if (!client.roomId) client.close(1008, 'join timeout') }, joinWithinMs)

  client.on('pong', () => { client.alive = true })
  client.on('message', (raw, isBinary) => {
    if (isBinary) return
    if (!allowMessage(client)) {
      send(client, { type: 'error', message: 'Slow down.' })
      client.close(1008, 'rate limit')
      return
    }
    let message: Record<string, unknown>
    try { message = JSON.parse(raw.toString()) } catch { send(client, { type: 'error', message: 'Invalid message.' }); return }
    if (!message || typeof message !== 'object' || Array.isArray(message)) { send(client, { type: 'error', message: 'Invalid message.' }); return }

    if (message.type === 'ping') { send(client, { type: 'pong' }); return }

    if (message.type === 'join') {
      const roomId = typeof message.roomId === 'string' ? message.roomId.trim() : ''
      if (!roomIdPattern.test(roomId)) { send(client, { type: 'error', message: 'Invalid room ID.' }); return }
      leave(client)
      let room = rooms.get(roomId)
      if (!room) {
        if (rooms.size >= maxRooms) { send(client, { type: 'error', message: 'The server is very busy. Try again soon.' }); return }
        room = { members: new Map(), locked: false }
      }
      if (room.members.size >= maxRoomSize) { send(client, { type: 'room-full', max: maxRoomSize }); return }
      if (room.locked) { send(client, { type: 'room-locked' }); return }
      rooms.set(roomId, room)
      client.roomId = roomId
      clearTimeout(client.joinTimer)
      send(client, { type: 'joined', id: client.id, max: maxRoomSize, locked: room.locked })
      // Introduce the newcomer to everyone. The newcomer is "polite": if both sides
      // offer at the same moment, it yields to whoever was already here.
      room.members.forEach((peer) => {
        send(peer, { type: 'peer-ready', peerId: client.id, polite: false })
        send(client, { type: 'peer-ready', peerId: peer.id, polite: true })
      })
      room.members.set(client.id, client)
      return
    }

    const room = client.roomId ? rooms.get(client.roomId) : undefined
    if (message.type === 'lock') {
      if (!room || typeof message.locked !== 'boolean') return
      room.locked = message.locked
      room.members.forEach((peer) => send(peer, { type: 'room-state', locked: room.locked, by: client.id }))
      return
    }

    if (typeof message.type !== 'string' || !(directed.has(message.type) || broadcast.has(message.type))) return
    if (!room) { send(client, { type: 'error', message: 'Join a room first.' }); return }
    const clean = sanitize(message)
    if (!clean) return
    const relayed = { ...clean, from: client.id }
    if (directed.has(message.type)) {
      const target = typeof message.to === 'string' && peerIdPattern.test(message.to) ? room.members.get(message.to) : undefined
      if (target && target !== client) send(target, relayed)
      return
    }
    room.members.forEach((peer) => { if (peer !== client) send(peer, relayed) })
  })
  client.on('close', () => {
    clearTimeout(client.joinTimer)
    leave(client)
    const remaining = (socketsPerIp.get(client.ip) ?? 1) - 1
    if (remaining > 0) socketsPerIp.set(client.ip, remaining)
    else socketsPerIp.delete(client.ip)
  })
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
