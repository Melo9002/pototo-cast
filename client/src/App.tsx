import { useCallback, useEffect, useMemo, useState } from 'react'
import { I18n, initialLang, saveLang, translator, type Lang } from './i18n'
import { Landing } from './Landing'
import { RoomProblem, RoomView } from './RoomView'
import { cleanName } from './room'
import { loadQuality, saveQuality, type QualitySettings } from './quality'
import { newRoomId, roomFromUrl, type RoomParam } from './rooms'

const nameKey = 'pototo-name'
const nicknames = ['Spud', 'Tater', 'Hashbrown', 'Gnocchi', 'Mash', 'Wedge', 'Rosti', 'Chip']
/** The server's default room size; it reports the real number once you join. */
const defaultMaxRoom = 6

function savedName() {
  const saved = cleanName(localStorage.getItem(nameKey) ?? '')
  return saved || `${nicknames[Math.floor(Math.random() * nicknames.length)]} ${Math.floor(10 + Math.random() * 90)}`
}

export default function App() {
  const [lang, setLangState] = useState<Lang>(initialLang)
  const [route, setRoute] = useState<RoomParam>(() => roomFromUrl())
  const [name, setName] = useState(savedName)
  const [quality, setQualityState] = useState<QualitySettings>(loadQuality)
  const i18n = useMemo(() => ({ t: translator(lang), lang }), [lang])

  useEffect(() => { document.documentElement.lang = lang }, [lang])
  useEffect(() => {
    const timer = setTimeout(() => { try { localStorage.setItem(nameKey, cleanName(name)) } catch { /* ignore */ } }, 400)
    return () => clearTimeout(timer)
  }, [name])
  useEffect(() => {
    const onPop = () => setRoute(roomFromUrl())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const setLang = useCallback((next: Lang) => { setLangState(next); saveLang(next) }, [])
  const setQuality = useCallback((next: QualitySettings) => { setQualityState(next); saveQuality(next) }, [])

  const goToRoom = useCallback((id: string) => {
    window.history.pushState({}, '', `?room=${encodeURIComponent(id)}`)
    setRoute({ kind: 'room', id })
  }, [])
  const goHome = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    window.history.pushState({}, '', window.location.pathname)
    setRoute({ kind: 'none' })
  }, [])
  const createRoom = useCallback(() => goToRoom(newRoomId()), [goToRoom])

  return <I18n.Provider value={i18n}>
    {route.kind === 'none' && <Landing onCreate={createRoom} onJoin={goToRoom} onLang={setLang} maxRoom={defaultMaxRoom} />}
    {route.kind === 'invalid' && <RoomProblem kind="invalid" onRetry={() => window.location.reload()} onNewRoom={createRoom} onHome={goHome} />}
    {route.kind === 'room' && <RoomView key={route.id} roomId={route.id} name={name} onName={setName} quality={quality} onQuality={setQuality}
      lang={lang} onLang={setLang} onLeave={goHome} onNewRoom={createRoom} />}
  </I18n.Provider>
}
