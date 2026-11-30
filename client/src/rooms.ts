/** Room links: how they're made, read and recognized. */

export const roomIdPattern = /^[A-Za-z0-9_-]{1,64}$/

/**
 * 128 random bits, URL-safe (22 characters). The link is the invitation: anyone who has it
 * can join until the room is locked, so it must not be guessable.
 */
export function newRoomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export type RoomParam = { kind: 'none' } | { kind: 'room'; id: string } | { kind: 'invalid' }

export function roomFromUrl(search = window.location.search): RoomParam {
  const params = new URLSearchParams(search)
  if (!params.has('room')) return { kind: 'none' }
  const id = params.get('room')?.trim() ?? ''
  return roomIdPattern.test(id) ? { kind: 'room', id } : { kind: 'invalid' }
}

/** Accept a full invite link or a bare room code. */
export function parseInvite(text: string): string | undefined {
  const value = text.trim()
  if (!value) return undefined
  try {
    const url = new URL(value)
    const id = url.searchParams.get('room')?.trim()
    return id && roomIdPattern.test(id) ? id : undefined
  } catch {
    const match = value.match(/[?&]room=([^&\s#]+)/)
    const id = match ? decodeURIComponent(match[1]) : value
    return roomIdPattern.test(id) ? id : undefined
  }
}

export function roomUrl(id: string) {
  return `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(id)}`
}
