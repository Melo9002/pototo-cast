import { test } from 'node:test'
import assert from 'node:assert/strict'

// rooms.ts reads window.location; give it a tiny stand-in.
Object.assign(globalThis, { window: { location: { origin: 'https://melo9002.github.io', pathname: '/pototo-cast/', search: '' } } })
const { newRoomId, parseInvite, roomFromUrl, roomIdPattern, roomUrl } = await import('../src/rooms.ts')

test('new room ids carry 128 random bits and are URL-safe', () => {
  const ids = new Set(Array.from({ length: 2000 }, () => newRoomId()))
  assert.equal(ids.size, 2000)
  for (const id of ids) {
    assert.equal(id.length, 22)
    assert.match(id, roomIdPattern)
  }
})

test('invite links and bare codes are understood; junk is not', () => {
  assert.equal(parseInvite('https://melo9002.github.io/pototo-cast/?room=abc_DEF-123'), 'abc_DEF-123')
  assert.equal(parseInvite('  melo9002.github.io/pototo-cast/?room=xyz789  '), 'xyz789')
  assert.equal(parseInvite('abc123'), 'abc123')
  assert.equal(parseInvite('https://example.com/'), undefined)
  assert.equal(parseInvite('../../etc/passwd'), undefined)
  assert.equal(parseInvite(''), undefined)
})

test('the address bar is read safely', () => {
  assert.deepEqual(roomFromUrl(''), { kind: 'none' })
  assert.deepEqual(roomFromUrl('?room=good_id'), { kind: 'room', id: 'good_id' })
  assert.deepEqual(roomFromUrl('?room=<script>'), { kind: 'invalid' })
  assert.equal(roomUrl('a1'), 'https://melo9002.github.io/pototo-cast/?room=a1')
})
