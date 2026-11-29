import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { WebSocket } from 'ws'
import { createServer } from 'node:net'

test('rooms introduce everyone and relay signals to the right friend', { timeout: 15000 }, async () => {
  const probe = createServer()
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve))
  const port = probe.address().port
  await new Promise((resolve) => probe.close(resolve))
  const server = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], { cwd: process.cwd(), env: { ...process.env, PORT: String(port), MAX_ROOM_SIZE: '3' }, stdio: ['ignore', 'pipe', 'pipe'] })
  const clients = []
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Server did not start')), 5000)
      server.stdout.once('data', () => { clearTimeout(timeout); resolve() })
      server.once('exit', () => { clearTimeout(timeout); reject(new Error('Server exited early')) })
    })
    const connect = async (roomId) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}`)
      clients.push(socket)
      const messages = []
      const waiting = []
      socket.on('message', (data) => { const message = JSON.parse(data.toString()); const next = waiting.shift(); next ? next(message) : messages.push(message) })
      await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject) })
      socket.send(JSON.stringify({ type: 'join', roomId }))
      const next = () => messages.length ? Promise.resolve(messages.shift()) : new Promise((resolve) => waiting.push(resolve))
      const silent = async () => { await new Promise((resolve) => setTimeout(resolve, 150)); assert.equal(messages.length, 0, `unexpected ${JSON.stringify(messages)}`) }
      return { socket, next, silent, send: (message) => socket.send(JSON.stringify(message)) }
    }

    const a = await connect('room-a')
    const joinedA = await a.next()
    assert.equal(joinedA.type, 'joined')
    const b = await connect('room-a')
    const joinedB = await b.next()
    assert.deepEqual(await a.next(), { type: 'peer-ready', peerId: joinedB.id, polite: false })
    assert.deepEqual(await b.next(), { type: 'peer-ready', peerId: joinedA.id, polite: true })

    const c = await connect('room-a')
    const joinedC = await c.next()
    assert.equal((await a.next()).peerId, joinedC.id)
    assert.equal((await b.next()).peerId, joinedC.id)
    const introducedToC = [await c.next(), await c.next()].map((message) => message.peerId).sort()
    assert.deepEqual(introducedToC, [joinedA.id, joinedB.id].sort())

    const d = await connect('room-a')
    assert.equal((await d.next()).type, 'room-full')

    // Directed messages reach only their target, stamped with the sender.
    a.send({ type: 'description', to: joinedC.id, description: { type: 'offer', sdp: 'for-c' } })
    const atC = await c.next()
    assert.equal(atC.description.sdp, 'for-c')
    assert.equal(atC.from, joinedA.id)
    await b.silent()

    // Broadcasts reach everyone else.
    b.send({ type: 'share-stopped' })
    assert.deepEqual([(await a.next()).from, (await c.next()).from], [joinedB.id, joinedB.id])
    b.send({ type: 'join-everyone-else', payload: 'ignored' })
    await a.silent()

    b.socket.close()
    assert.deepEqual(await a.next(), { type: 'peer-left', peerId: joinedB.id })
    assert.deepEqual(await c.next(), { type: 'peer-left', peerId: joinedB.id })

    const bad = await connect('../nope')
    assert.equal((await bad.next()).type, 'error')
    const health = await fetch(`http://127.0.0.1:${port}/health`)
    assert.equal(health.status, 200)
  } finally {
    clients.forEach((client) => client.terminate())
    server.kill()
  }
})
