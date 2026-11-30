// Unit tests for the pure logic: quality math, invite links and link ratings.
// Run with: npm run test:unit
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bitrateCap, captureConstraints, estimatedUpload, perViewerBitrate, scaleDownFactor, type QualitySettings } from '../src/quality.ts'
import { rateLink, worstQuality } from '../src/stats.ts'

const q = (resolution: 720 | 1080, frameRate: 30 | 60, uploadLimit: QualitySettings['uploadLimit'] = 'normal'): QualitySettings => ({ resolution, frameRate, uploadLimit })

test('each preset has its own bitrate cap', () => {
  assert.equal(bitrateCap(q(720, 30)), 2_500_000)
  assert.equal(bitrateCap(q(720, 60)), 4_000_000)
  assert.equal(bitrateCap(q(1080, 30)), 5_000_000)
  assert.equal(bitrateCap(q(1080, 60)), 8_000_000)
})

test('one viewer gets the full cap; a crowd shares the upload budget with a floor', () => {
  assert.equal(perViewerBitrate(q(1080, 60), 1), 8_000_000)
  assert.equal(perViewerBitrate(q(1080, 60), 2), 6_000_000)
  assert.equal(perViewerBitrate(q(1080, 60), 5), 2_400_000)
  assert.equal(perViewerBitrate(q(720, 30), 4), 2_500_000, 'small presets fit four viewers at full quality')
  assert.equal(perViewerBitrate(q(1080, 60, 'low'), 5), 1_200_000, 'never below the floor')
  assert.equal(perViewerBitrate(q(1080, 60, 'high'), 3), 8_000_000)
  assert.equal(estimatedUpload(q(1080, 60), 0), 0)
  assert.equal(estimatedUpload(q(1080, 60), 2), 2 * (6_000_000 + 128_000))
})

test('scaling keeps the aspect ratio and never upscales', () => {
  assert.equal(scaleDownFactor(q(720, 60), 1920, 1080), 1.5)
  assert.equal(scaleDownFactor(q(720, 60), 2560, 1440), 2)
  assert.equal(scaleDownFactor(q(1080, 60), 1280, 720), 1, 'small sources stay as they are')
  assert.equal(scaleDownFactor(q(1080, 60), 3440, 1440), 3440 / 1920, 'ultrawide fits by width')
  assert.equal(scaleDownFactor(q(720, 30), 1080, 1920), 1.5, 'portrait fits too')
  assert.equal(scaleDownFactor(q(720, 30)), 1, 'unknown size: leave it')
})

test('capture constraints are upper bounds', () => {
  assert.deepEqual(captureConstraints(q(720, 30)), { width: { max: 1280 }, height: { max: 720 }, frameRate: { ideal: 30, max: 30 } })
})

test('link ratings come from measurements only', () => {
  assert.equal(rateLink({}), 'unknown')
  assert.equal(rateLink({ rtt: 0.04, receiving: { loss: 0, flowing: true } }), 'good')
  assert.equal(rateLink({ rtt: 0.2 }), 'fair')
  assert.equal(rateLink({ rtt: 0.05, sending: { loss: 0.12, flowing: true } }), 'poor')
  assert.equal(worstQuality(['good', 'unknown', 'fair']), 'fair')
  assert.equal(worstQuality(['unknown']), 'unknown')
})
