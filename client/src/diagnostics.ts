/**
 * A small connection log people can copy and send when something goes wrong ("it said
 * reconnecting when I came back to the tab"). Only connection events go in: no names, no
 * room codes, no media. It lives in sessionStorage so a reload of the tab keeps it.
 */

const maxEntries = 300
const storageKey = 'pototo-diag'

let entries: string[] = load()

function load(): string[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? '[]') as unknown
    return Array.isArray(saved) ? saved.filter((line): line is string => typeof line === 'string').slice(-maxEntries) : []
  } catch {
    return []
  }
}

function save() {
  try { sessionStorage.setItem(storageKey, JSON.stringify(entries)) } catch { /* private mode or full: memory only */ }
}

function stamp(date = new Date()) {
  const pad = (value: number, size = 2) => String(value).padStart(size, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`
}

function hidden() {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden'
}

/** Record one event. `detail` should be short and must not contain names or room codes. */
export function logEvent(event: string, detail?: string) {
  entries.push(`${stamp()}${hidden() ? ' [bg]' : ''} ${event}${detail ? ` ${detail}` : ''}`)
  if (entries.length > maxEntries) entries = entries.slice(-maxEntries)
  save()
}

/** A short, stable label for a peer id, so the log can tell friends apart without names. */
export function peerLabel(peerId: string) {
  return `peer-${peerId.slice(0, 4)}`
}

/** The whole log with a little context on top, ready to paste into a chat. */
export function diagnosticsReport(version: string) {
  const header = [
    `PototoCast ${version}`,
    `${new Date().toISOString()}`,
    typeof navigator !== 'undefined' ? navigator.userAgent : '',
    '',
  ]
  return [...header, ...entries].join('\n')
}

export function clearDiagnostics() {
  entries = []
  save()
}
