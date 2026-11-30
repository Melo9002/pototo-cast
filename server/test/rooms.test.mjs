import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { WebSocket } from 'ws'
import { createServer } from 'node:net'

let port
let server
const clients = []

before(async () => {
  const probe = createServer()
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve))
  port = probe.address().port
  await new Promise((resolve) => probe.close(resolve))
  server = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port), MAX_ROOM_SIZE: '3', MESSAGE_BURST: '40', MESSAGES_PER_SECOND: '5', MAX_SOCKETS_PER_IP: '50' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Server did not start')), 5000)
    server.stdout.once('data', () => { clearTimeout(timeout); resolve() })
    server.once('exit', () => { clearTimeout(timeout); reject(new Error('Server exited early')) })
  })
})

after(() => {
  clients.forEach((client) => client.terminate())
  server?.kill()
})

async function connect(roomId) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`)
  clients.push(socket)
  const messages = []
  const waiting = []
  let closed = false
  socket.on('close', () => { closed = true })
  socket.on('message', (data) => { const message = JSON.parse(data.toString()); const next = waiting.shift(); next ? next(message) : messages.push(message) })
  await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject) })
  const send = (message) => socket.send(JSON.stringify(message))
  if (roomId) send({ type: 'join', roomId })
  const next = () => messages.length ? Promise.resolve(messages.shift()) : new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('no message arrived')), 3000)
    waiting.push((message) => { clearTimeout(timer); resolve(message) })
  })
  const silent = async () => { await new Promise((resolve) => setTimeout(resolve, 150)); assert.equal(messages.length, 0, `unexpected ${JSON.stringify(messages)}`) }
  return { socket, next, silent, send, isClosed: () => closed }
}

const room = (name) => `${name}-${Math.random().toString(36).slice(2)}`

test('rooms introduce everyone and relay signals to the right friend', async () => {
  const id = room('intro')
  const a = await connect(id)
  const joinedA = await a.next()
  assert.equal(joinedA.type, 'joined')
  assert.equal(joinedA.locked, false)
  const b = await connect(id)
  const joinedB = await b.next()
  assert.deepEqual(await a.next(), { type: 'peer-ready', peerId: joinedB.id, polite: false })
  assert.deepEqual(await b.next(), { type: 'peer-ready', peerId: joinedA.id, polite: true })

  const c = await connect(id)
  const joinedC = await c.next()
  assert.equal((await a.next()).peerId, joinedC.id)
  assert.equal((await b.next()).peerId, joinedC.id)
  const introducedToC = [await c.next(), await c.next()].map((message) => message.peerId).sort()
  assert.deepEqual(introducedToC, [joinedA.id, joinedB.id].sort())

  const d = await connect(id)
  assert.deepEqual(await d.next(), { type: 'room-full', max: 3 })

  a.send({ type: 'description', to: joinedC.id, description: { type: 'offer', sdp: 'for-c' } })
  const atC = await c.next()
  assert.equal(atC.description.sdp, 'for-c')
  assert.equal(atC.from, joinedA.id)
  await b.silent()

  c.send({ type: 'watch', to: joinedA.id, watching: false })
  assert.deepEqual(await a.next(), { type: 'watch', watching: false, from: joinedC.id })

  b.send({ type: 'share-stopped' })
  assert.deepEqual([(await a.next()).from, (await c.next()).from], [joinedB.id, joinedB.id])

  b.socket.close()
  assert.deepEqual(await a.next(), { type: 'peer-left', peerId: joinedB.id })
  assert.deepEqual(await c.next(), { type: 'peer-left', peerId: joinedB.id })
})

test('rooms are isolated from each other', async () => {
  const a = await connect(room('one'))
  const joinedA = await a.next()
  const b = await connect(room('two'))
  await b.next()
  b.send({ type: 'description', to: joinedA.id, description: { type: 'offer', sdp: 'sneaky' } })
  b.send({ type: 'share-stopped' })
  await a.silent()
})

test('relayed messages carry only known fields', async () => {
  const id = room('clean')
  const a = await connect(id)
  const joinedA = await a.next()
  const b = await connect(id)
  await b.next()
  await a.next(); await b.next()
  b.send({ type: 'hello', to: joinedA.id, name: 'Ana', evil: '<script>', from: 'spoofed' })
  const hello = await a.next()
  assert.equal(hello.name, 'Ana')
  assert.equal(hello.evil, undefined)
  assert.notEqual(hello.from, 'spoofed')
  b.send({ type: 'description', to: joinedA.id, description: { type: 'nonsense', sdp: 'x' } })
  b.send({ type: 'watch', to: joinedA.id, watching: 'yes' })
  b.send({ type: 'join-everyone-else', payload: 'ignored' })
  await a.silent()
})

test('a locked room turns newcomers away until it is unlocked', async () => {
  const id = room('lock')
  const a = await connect(id)
  const joinedA = await a.next()
  a.send({ type: 'lock', locked: true })
  assert.deepEqual(await a.next(), { type: 'room-state', locked: true, by: joinedA.id })
  const late = await connect(id)
  assert.deepEqual(await late.next(), { type: 'room-locked' })
  a.send({ type: 'lock', locked: false })
  assert.equal((await a.next()).locked, false)
  const friend = await connect(id)
  assert.equal((await friend.next()).type, 'joined')
})

test('an empty room forgets its lock', async () => {
  const id = room('forget')
  const a = await connect(id)
  await a.next()
  a.send({ type: 'lock', locked: true })
  await a.next()
  a.socket.close()
  await new Promise((resolve) => setTimeout(resolve, 100))
  const b = await connect(id)
  const joined = await b.next()
  assert.equal(joined.type, 'joined')
  assert.equal(joined.locked, false)
})

test('ping gets a pong, bad room ids are refused, health answers', async () => {
  const a = await connect()
  a.send({ type: 'ping' })
  assert.deepEqual(await a.next(), { type: 'pong' })
  a.send({ type: 'join', roomId: '../nope' })
  assert.deepEqual(await a.next(), { type: 'error', message: 'Invalid room ID.' })
  const health = await fetch(`http://127.0.0.1:${port}/health`)
  assert.equal(health.status, 200)
})

test('a flood of messages closes the socket', async () => {
  const a = await connect(room('flood'))
  await a.next()
  for (let i = 0; i < 200; i++) a.send({ type: 'share-stopped' })
  await new Promise((resolve) => setTimeout(resolve, 300))
  assert.equal(a.isClosed(), true)
})
