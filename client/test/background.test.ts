// Background-safe timers and the connection log.
// Run with: npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { after, every } from '../src/timers.ts'
import { clearDiagnostics, diagnosticsReport, logEvent, peerLabel } from '../src/diagnostics.ts'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

test('after() fires once and can be cancelled', async () => {
  let fired = 0
  after(10, () => { fired += 1 })
  const cancel = after(10, () => { fired += 100 })
  cancel()
  await wait(40)
  assert.equal(fired, 1)
})

test('every() repeats until stopped', async () => {
  let ticks = 0
  const stop = every(10, () => { ticks += 1 })
  await wait(55)
  stop()
  const seen = ticks
  assert.ok(seen >= 3, `expected a few ticks, saw ${seen}`)
  await wait(40)
  assert.equal(ticks, seen, 'no ticks after stopping')
})

test('the connection log keeps the newest entries and no more than its cap', () => {
  clearDiagnostics()
  for (let index = 0; index < 350; index += 1) logEvent('event', String(index))
  const lines = diagnosticsReport('9.9.9').split('\n')
  assert.equal(lines[0], 'PototoCast 9.9.9')
  const events = lines.filter((line) => line.includes(' event '))
  assert.equal(events.length, 300)
  assert.ok(events[0].endsWith(' event 50'))
  assert.ok(events.at(-1)!.endsWith(' event 349'))
  clearDiagnostics()
})

test('peers are labelled by a short id, never a name', () => {
  assert.equal(peerLabel('a1b2c3d4-e5f6'), 'peer-a1b2')
})
