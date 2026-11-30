/**
 * Turns RTCPeerConnection.getStats() into a few human-sized numbers. Everything here is a
 * measurement from the browser; a value the browser doesn't report stays undefined and the
 * UI says "not available" instead of guessing.
 */

export type LinkQuality = 'good' | 'fair' | 'poor' | 'unknown'

export interface DirectionStats {
  width?: number
  height?: number
  fps?: number
  bitrate?: number
  /** Share of packets lost in the last interval, 0–1. */
  loss?: number
  /** Why the sender is holding back quality ("bandwidth", "cpu"), when reported. */
  limitedBy?: string
  /** True when bytes actually moved during the last interval. */
  flowing: boolean
}

export interface PeerStats {
  at: number
  /** What we send to this friend (our screen), if we're sharing. */
  sending?: DirectionStats
  /** What we receive from this friend (their screen), if they share. */
  receiving?: DirectionStats
  rtt?: number
  relayed?: boolean
  availableOutgoing?: number
  quality: LinkQuality
}

interface Counters { at: number; bytesSent?: number; bytesReceived?: number; packetsLost?: number; packetsReceived?: number; packetsSent?: number; remoteLost?: number }

type StatsRecord = Record<string, unknown> & { type: string; id: string }

const num = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : undefined

/** Keeps the previous sample per connection so it can report rates instead of totals. */
export class StatsReader {
  private previous?: Counters

  async read(connection: RTCPeerConnection): Promise<PeerStats> {
    const report = await connection.getStats()
    const all: StatsRecord[] = []
    report.forEach((value) => all.push(value as StatsRecord))
    const byId = new Map(all.map((stat) => [stat.id, stat]))
    const now = performance.now()

    const outVideo = all.filter((s) => s.type === 'outbound-rtp' && s.kind === 'video')
    const inVideo = all.filter((s) => s.type === 'inbound-rtp' && s.kind === 'video')
    const outbound = all.filter((s) => s.type === 'outbound-rtp')
    const inbound = all.filter((s) => s.type === 'inbound-rtp')
    const remoteInbound = all.filter((s) => s.type === 'remote-inbound-rtp' && s.kind === 'video')

    const sum = (list: StatsRecord[], key: string) => list.reduce((total, stat) => total + (num(stat[key]) ?? 0), 0)
    const counters: Counters = {
      at: now,
      bytesSent: sum(outbound, 'bytesSent'),
      bytesReceived: sum(inbound, 'bytesReceived'),
      packetsLost: sum(inbound, 'packetsLost'),
      packetsReceived: sum(inbound, 'packetsReceived'),
      packetsSent: sum(outVideo, 'packetsSent'),
      remoteLost: sum(remoteInbound, 'packetsLost'),
    }
    const previous = this.previous
    this.previous = counters
    const seconds = previous ? (now - previous.at) / 1000 : 0
    const rate = (current?: number, before?: number) => previous && seconds > 0 && current !== undefined && before !== undefined ? Math.max(0, (current - before) * 8 / seconds) : undefined

    const pair = selectedPair(all, byId)
    const local = pair ? byId.get(String(pair.localCandidateId)) : undefined
    const remote = pair ? byId.get(String(pair.remoteCandidateId)) : undefined

    let sending: DirectionStats | undefined
    if (outVideo.length) {
      const main = outVideo.reduce((best, stat) => (num(stat.frameWidth) ?? 0) > (num(best.frameWidth) ?? 0) ? stat : best)
      const sentBits = rate(counters.bytesSent, previous?.bytesSent)
      const sentPackets = previous ? (counters.packetsSent ?? 0) - (previous.packetsSent ?? 0) : 0
      const lostPackets = previous ? (counters.remoteLost ?? 0) - (previous.remoteLost ?? 0) : 0
      const fractionLost = num(remoteInbound[0]?.fractionLost)
      sending = {
        width: num(main.frameWidth),
        height: num(main.frameHeight),
        fps: num(main.framesPerSecond),
        bitrate: sentBits,
        loss: fractionLost ?? (sentPackets > 0 ? Math.max(0, lostPackets) / sentPackets : undefined),
        limitedBy: typeof main.qualityLimitationReason === 'string' && main.qualityLimitationReason !== 'none' ? main.qualityLimitationReason : undefined,
        flowing: (sentBits ?? 0) > 20_000,
      }
    }

    let receiving: DirectionStats | undefined
    if (inVideo.length) {
      const main = inVideo.reduce((best, stat) => (num(stat.bytesReceived) ?? 0) > (num(best.bytesReceived) ?? 0) ? stat : best)
      const receivedBits = rate(counters.bytesReceived, previous?.bytesReceived)
      const lost = previous ? (counters.packetsLost ?? 0) - (previous.packetsLost ?? 0) : 0
      const got = previous ? (counters.packetsReceived ?? 0) - (previous.packetsReceived ?? 0) : 0
      receiving = {
        width: num(main.frameWidth),
        height: num(main.frameHeight),
        fps: num(main.framesPerSecond),
        bitrate: receivedBits,
        loss: got + lost > 0 ? Math.max(0, lost) / (got + lost) : undefined,
        flowing: (receivedBits ?? 0) > 20_000,
      }
    }

    const rtt = num(pair?.currentRoundTripTime) ?? num(remoteInbound[0]?.roundTripTime)
    const relayed = local || remote ? local?.candidateType === 'relay' || remote?.candidateType === 'relay' : undefined
    const stats: PeerStats = {
      at: Date.now(),
      sending,
      receiving,
      rtt,
      relayed,
      availableOutgoing: num(pair?.availableOutgoingBitrate),
      quality: 'unknown',
    }
    stats.quality = rateLink(stats)
    return stats
  }
}

function selectedPair(all: StatsRecord[], byId: Map<string, StatsRecord>) {
  const transport = all.find((s) => s.type === 'transport' && s.selectedCandidatePairId)
  if (transport) return byId.get(String(transport.selectedCandidatePairId))
  return all.find((s) => s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded')
}

/** A friendly traffic light from round-trip time, loss and frame rate. */
export function rateLink(stats: Pick<PeerStats, 'rtt' | 'sending' | 'receiving'>): LinkQuality {
  const loss = Math.max(stats.sending?.loss ?? 0, stats.receiving?.loss ?? 0)
  const rtt = stats.rtt
  if (rtt === undefined && stats.sending?.loss === undefined && stats.receiving?.loss === undefined) return 'unknown'
  if ((rtt ?? 0) > 0.35 || loss > 0.08) return 'poor'
  if ((rtt ?? 0) > 0.15 || loss > 0.02) return 'fair'
  return 'good'
}

export function worstQuality(list: LinkQuality[]): LinkQuality {
  for (const level of ['poor', 'fair', 'good'] as const) if (list.includes(level)) return level
  return 'unknown'
}
