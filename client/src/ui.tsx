import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import mascotUrl from './pototo-mascot.webp'
import type { LinkQuality } from './stats'
import { useI18n, type Key } from './i18n'

export { mascotUrl }

export function Mascot({ className = '', decorative = false }: { className?: string; decorative?: boolean }) {
  const { t } = useI18n()
  return <img className={`mascot ${className}`} src={mascotUrl} width={640} height={700} alt={decorative ? '' : t('mascotAlt')} draggable={false} />
}

const linkKeys: Record<LinkQuality | 'none', Key> = { good: 'linkGood', fair: 'linkFair', poor: 'linkPoor', unknown: 'linkUnknown', none: 'linkNone' }

/** Three bars plus a word, so the state never depends on color alone. */
export function SignalBars({ level }: { level: LinkQuality | 'none' }) {
  const { t } = useI18n()
  const lit = level === 'good' ? 3 : level === 'fair' ? 2 : level === 'poor' ? 1 : 0
  return <span className={`signal signal-${level}`}>
    <span className="bars" aria-hidden="true">{[1, 2, 3].map((bar) => <i key={bar} className={bar <= lit ? 'on' : ''} />)}</span>
    <span className="signal-word">{t(linkKeys[level])}</span>
  </span>
}

export function initials(name: string) {
  const trimmed = name.trim()
  if (!trimmed) return '🥔'
  const first = [...trimmed][0]
  return /\p{L}|\p{N}/u.test(first) ? first.toUpperCase() : first
}

/** Stable, friendly color per name. Text and an icon carry the meaning; color is a bonus. */
export function avatarHue(name: string) {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) % 360
  return hash
}

export interface Toast { id: number; text: string; tone?: 'info' | 'warn' | 'happy'; mascot?: boolean }

export function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([])
  const counter = useRef(0)
  const push = useCallback((toast: Omit<Toast, 'id'>, ms = 5000) => {
    const id = ++counter.current
    setToasts((list) => [...list.slice(-3), { ...toast, id }])
    setTimeout(() => setToasts((list) => list.filter((item) => item.id !== id)), ms)
  }, [])
  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((item) => item.id !== id)), [])
  return { toasts, push, dismiss }
}

export function Toasts({ toasts, dismiss }: { toasts: Toast[]; dismiss: (id: number) => void }) {
  const { t } = useI18n()
  return <div className="toasts" role="status" aria-live="polite">
    {toasts.map((toast) => <div key={toast.id} className={`toast toast-${toast.tone ?? 'info'}`}>
      {toast.mascot && <img className="toast-mascot" src={mascotUrl} alt="" />}
      <span>{toast.text}</span>
      <button className="toast-close" onClick={() => dismiss(toast.id)} aria-label={t('close')}>×</button>
    </div>)}
  </div>
}

/** A small accessible side sheet: focus moves in, Escape closes, focus returns on close. */
export function Sheet({ title, onClose, children, className = '' }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  const { t } = useI18n()
  const titleId = useId()
  const panel = useRef<HTMLDivElement>(null)
  // The room re-renders every couple of seconds (live stats). Keep the latest onClose in a
  // ref so the focus handling below runs once per opening, not on every re-render.
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const focusables = () => [...(panel.current?.querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex]:not([tabindex="-1"])') ?? [])].filter((element) => !element.hasAttribute('disabled'))
    // Start on the first real field, not the close button.
    const first = panel.current?.querySelector<HTMLElement>('.sheet-body input, .sheet-body select, .sheet-body button') ?? focusables()[0]
    first?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !(event.target instanceof HTMLSelectElement)) { close.current(); return }
      if (event.key !== 'Tab') return
      // Keep Tab inside the panel while it's open.
      const list = focusables()
      if (!list.length) return
      const index = list.indexOf(document.activeElement as HTMLElement)
      if (event.shiftKey && index <= 0) { event.preventDefault(); list[list.length - 1].focus() }
      else if (!event.shiftKey && index === list.length - 1) { event.preventDefault(); list[0].focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); previous?.focus?.() }
  }, [])
  return <div className="sheet-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) close.current() }}>
    <div ref={panel} className={`sheet ${className}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <header className="sheet-head"><h2 id={titleId}>{title}</h2><button className="icon-button" onClick={onClose} aria-label={t('close')}>×</button></header>
      <div className="sheet-body">{children}</div>
    </div>
  </div>
}

/** Two or three mutually exclusive choices that look like a little switch. */
export function Segmented<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return <div className="segmented" role="radiogroup" aria-label={label}>
    {options.map((option) => <button key={String(option.value)} role="radio" aria-checked={option.value === value} className={option.value === value ? 'on' : ''} onClick={() => onChange(option.value)}>{option.label}</button>)}
  </div>
}

export function useNow(active: boolean, every = 1000) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(timer)
  }, [active, every])
  return now
}

export function elapsed(since: number, now: number) {
  const seconds = Math.max(0, Math.floor((now - since) / 1000))
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const pad = (value: number) => String(value).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}
