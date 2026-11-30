/**
 * Stream quality: what the sharer asks the browser for, and how upload is split across
 * viewers. Everything here is a target or an upper bound. The browser's congestion
 * control can (and should) go lower when the network can't keep up.
 */

export type Resolution = 720 | 1080
export type FrameRate = 30 | 60
export type UploadLimit = 'low' | 'normal' | 'high'

export interface QualitySettings {
  resolution: Resolution
  frameRate: FrameRate
  uploadLimit: UploadLimit
}

export const defaultQuality: QualitySettings = { resolution: 1080, frameRate: 60, uploadLimit: 'normal' }

/** Bitrate caps per viewer. Gameplay is high-motion, so 60 fps needs noticeably more than 30. */
const bitrateCaps: Record<Resolution, Record<FrameRate, number>> = {
  720: { 30: 2_500_000, 60: 4_000_000 },
  1080: { 30: 5_000_000, 60: 8_000_000 },
}

/** Rough total upload the sharer is willing to spend across all viewers. */
export const uploadBudgets: Record<UploadLimit, number> = {
  low: 5_000_000,
  normal: 12_000_000,
  high: 25_000_000,
}

/** Below this the picture turns to mush; better to let congestion control decide. */
const minimumPerViewer = 1_200_000
export const audioBitrate = 128_000

export const frameSize: Record<Resolution, { width: number; height: number }> = {
  720: { width: 1280, height: 720 },
  1080: { width: 1920, height: 1080 },
}

export function bitrateCap(quality: QualitySettings) {
  return bitrateCaps[quality.resolution][quality.frameRate]
}

/**
 * Per-viewer video bitrate. Only viewers actually watching this stream count, because
 * paused senders send nothing. One viewer gets the full preset cap; a crowd shares the
 * upload budget, but never drops below a floor that would make the stream unwatchable.
 */
export function perViewerBitrate(quality: QualitySettings, activeViewers: number) {
  const cap = bitrateCap(quality)
  const share = uploadBudgets[quality.uploadLimit] / Math.max(1, activeViewers)
  return Math.round(Math.min(cap, Math.max(minimumPerViewer, share)))
}

/** Estimated total upload while streaming to `activeViewers` people (video + audio). */
export function estimatedUpload(quality: QualitySettings, activeViewers: number) {
  if (activeViewers <= 0) return 0
  return (perViewerBitrate(quality, activeViewers) + audioBitrate) * activeViewers
}

/** Capture constraints: upper bounds, so a 16:10 or ultrawide screen keeps its shape. */
export function captureConstraints(quality: QualitySettings): MediaTrackConstraints {
  const { width, height } = frameSize[quality.resolution]
  return { width: { max: width }, height: { max: height }, frameRate: { ideal: quality.frameRate, max: quality.frameRate } }
}

/**
 * How much the encoder should shrink the captured frames to fit the preset box.
 * Never below 1, so small sources are never upscaled; one factor keeps the aspect ratio.
 */
export function scaleDownFactor(quality: QualitySettings, width?: number, height?: number) {
  if (!width || !height) return 1
  const box = frameSize[quality.resolution]
  // Compare the long and short edges so portrait captures (a phone mirror, a tall window) fit too.
  const long = Math.max(width, height)
  const short = Math.min(width, height)
  return Math.max(1, long / box.width, short / box.height)
}

export function qualityLabel(quality: Pick<QualitySettings, 'resolution' | 'frameRate'>) {
  return `${quality.resolution}p${quality.frameRate}`
}

export function formatBitrate(bitsPerSecond: number | undefined) {
  if (bitsPerSecond === undefined || !Number.isFinite(bitsPerSecond)) return undefined
  if (bitsPerSecond >= 1_000_000) return `${(bitsPerSecond / 1_000_000).toFixed(1)} Mbps`
  return `${Math.round(bitsPerSecond / 1000)} kbps`
}

const storageKey = 'pototo-quality'

export function loadQuality(): QualitySettings {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}') as Partial<QualitySettings>
    return {
      resolution: saved.resolution === 720 || saved.resolution === 1080 ? saved.resolution : defaultQuality.resolution,
      frameRate: saved.frameRate === 30 || saved.frameRate === 60 ? saved.frameRate : defaultQuality.frameRate,
      uploadLimit: saved.uploadLimit && saved.uploadLimit in uploadBudgets ? saved.uploadLimit : defaultQuality.uploadLimit,
    }
  } catch {
    return { ...defaultQuality }
  }
}

export function saveQuality(quality: QualitySettings) {
  try { localStorage.setItem(storageKey, JSON.stringify(quality)) } catch { /* private mode: keep it in memory */ }
}
