import { useEffect, useRef, useState } from 'react'
import { Room, cleanName, type Friend, type RemoteShare } from './room'
import { PopOutBadge, canPopOut, elapsed, openBadgeWindow, useNow } from './LiveBadge'
import mascot from './pototo-mascot.png'

const signalingUrl = import.meta.env.VITE_SIGNALING_URL || `ws://${window.location.hostname || 'localhost'}:8787`
const canShare = typeof navigator.mediaDevices?.getDisplayMedia === 'function'
const roomIdPattern = /^[A-Za-z0-9_-]{1,64}$/
const nameKey = 'pototo-name'
const nicknames = ['Spud', 'Tater', 'Hashbrown', 'Gnocchi', 'Mash', 'Wedge', 'Rosti', 'Chip']

function roomFromUrl() {
  const id = new URLSearchParams(window.location.search).get('room')?.trim() ?? ''
  return roomIdPattern.test(id) ? id : ''
}

function newRoomId() {
  return crypto.randomUUID().replaceAll('-', '').slice(0, 10)
}

function savedName() {
  const saved = cleanName(localStorage.getItem(nameKey) ?? '')
  return saved || `${nicknames[Math.floor(Math.random() * nicknames.length)]} ${Math.floor(10 + Math.random() * 90)}`
}

const listNames = (names: string[]) => names.length <= 2 ? names.join(' & ') : `${names.slice(0, -1).join(', ')} & ${names.at(-1)}`

export default function App() {
  const [roomId, setRoomId] = useState(roomFromUrl)
  const [name, setName] = useState(savedName)
  const [status, setStatus] = useState(canShare ? 'Create a room or open a shared link.' : 'Open a shared link to watch. This browser can’t share its screen.')
  const [online, setOnline] = useState(false)
  const [friends, setFriends] = useState<Friend[]>([])
  const [shares, setShares] = useState<RemoteShare[]>([])
  const [watching, setWatching] = useState<string>()
  const [localStream, setLocalStream] = useState<MediaStream>()
  const [liveSince, setLiveSince] = useState(0)
  const [badgeWindow, setBadgeWindow] = useState<Window>()
  const [showSelf, setShowSelf] = useState(true)
  const [volume, setVolume] = useState(1)
  const [muted, setMuted] = useState(false)
  const [needsUnmute, setNeedsUnmute] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const room = useRef<Room>()
  const stage = useRef<HTMLElement>(null)
  const mainVideo = useRef<HTMLVideoElement>(null)
  const selfVideo = useRef<HTMLVideoElement>(null)

  const roomUrl = roomId ? `${window.location.origin}${window.location.pathname}?room=${roomId}` : ''
  const current = shares.find((share) => share.peerId === watching) ?? shares[0]
  const sharing = Boolean(localStream)
  const now = useNow(sharing)
  const friendNames = friends.map((friend) => friend.name)

  useEffect(() => {
    if (!roomId) return
    const joined = new Room(roomId, signalingUrl, name, {
      status: setStatus,
      connected: setOnline,
      friends: setFriends,
      shares: setShares,
      localStream: setLocalStream,
    })
    room.current = joined
    joined.start()
    return () => {
      joined.leave()
      if (room.current === joined) room.current = undefined
      setOnline(false)
      setFriends([])
      setShares([])
      setLocalStream(undefined)
    }
    // The name is sent separately when it changes; only a new room needs a new connection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId])

  useEffect(() => {
    const timer = setTimeout(() => {
      localStorage.setItem(nameKey, cleanName(name))
      room.current?.setName(name)
    }, 400)
    return () => clearTimeout(timer)
  }, [name])

  // Main stage video: whichever friend's screen is selected.
  useEffect(() => {
    const element = mainVideo.current
    if (!element) return
    const stream = current?.stream
    if (element.srcObject === (stream ?? null)) return
    element.srcObject = stream ?? null
    setNeedsUnmute(false)
    if (!stream) return
    element.muted = muted
    // Browsers block autoplay with sound until the page has been clicked; start muted then.
    element.play().catch(() => {
      element.muted = true
      setNeedsUnmute(stream.getAudioTracks().length > 0)
      return element.play()
    }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.stream])

  useEffect(() => {
    const element = mainVideo.current
    if (!element) return
    element.volume = volume
    if (!needsUnmute) element.muted = muted
  }, [volume, muted, needsUnmute])

  useEffect(() => {
    if (selfVideo.current) selfVideo.current.srcObject = localStream ?? null
  }, [localStream, showSelf])

  // Going live: remember when, and close the pop-out badge when sharing ends.
  useEffect(() => {
    if (localStream) setLiveSince((since) => since || Date.now())
    else { setLiveSince(0); setBadgeWindow((open) => { open?.close(); return undefined }) }
  }, [localStream])

  // The tab title doubles as a live indicator when you're in another window.
  useEffect(() => {
    document.title = sharing ? (online ? '🔴 LIVE · PototoCast' : '⚪ Not connected · PototoCast') : current ? `▶ ${current.name} · PototoCast` : 'PototoCast'
  }, [sharing, online, current])

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement))
    const onKey = (event: KeyboardEvent) => {
      const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement
      if (!typing && (event.key === 'f' || event.key === 'F') && roomFromUrl()) toggleFullscreen()
    }
    document.addEventListener('fullscreenchange', onChange)
    window.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('fullscreenchange', onChange); window.removeEventListener('keydown', onKey) }
  }, [])

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    else void stage.current?.requestFullscreen?.().catch(() => {})
  }

  const createRoom = () => {
    const id = newRoomId()
    window.history.replaceState({}, '', `?room=${id}`)
    setRoomId(id)
  }

  const leaveRoom = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    window.history.replaceState({}, '', window.location.pathname)
    setRoomId('')
    setStatus('You left the room. Create a new one whenever you like.')
  }

  const startSharing = async () => {
    try {
      await room.current?.shareScreen()
    } catch (error) {
      const cancelled = error instanceof DOMException && error.name === 'NotAllowedError'
      setStatus(cancelled ? 'Screen sharing was cancelled.' : 'Could not start screen sharing.')
    }
  }

  const stopSharing = () => room.current?.stopSharing()

  const popOut = async () => {
    try {
      const target = await openBadgeWindow()
      if (!target) return
      target.addEventListener('pagehide', () => setBadgeWindow((open) => open === target ? undefined : open))
      setBadgeWindow(target)
    } catch {
      setStatus('Could not open the pop-out badge.')
    }
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(roomUrl)
      setStatus('Invite link copied! Paste it to your friends on Discord.')
    } catch {
      window.prompt('Copy this invite link:', roomUrl)
    }
  }

  const unmute = () => {
    const element = mainVideo.current
    if (!element) return
    element.muted = false
    setMuted(false)
    void element.play().catch(() => {})
    setNeedsUnmute(false)
  }

  if (!roomId) return <main>
    <header className="topbar"><a className="logo" href={window.location.pathname}><span>🥔</span> pototo<span>cast</span></a><span className="top-note">made for little hangouts <span>✦</span></span></header>
    <div className="layout"><section className="card">
      <p className="eyebrow"><span>✦</span> YOUR COZY CORNER OF THE INTERNET</p>
      <h1>Good games.<br /><em>Better company.</em></h1>
      <p className="tagline">Stream your game to your friends, and let them stream back. Take turns or all share at once. No accounts, no fuss. <span>♡</span></p>
      <button className="primary" onClick={createRoom}>Create a room</button>
      <p className="status" aria-live="polite"><span className="status-dot" />{status}</p>
      <div className="steps"><span><b>01</b> Make a room</span><span><b>02</b> Invite friends</span><span><b>03</b> Take turns streaming!</span></div>
    </section>
    <section className="screen-card" aria-hidden="true"><div className="screen-top"><span><i /> <i /> <i /></span><span>THE HANGOUT</span><span>✧</span></div><div className="viewer">
      <div className="placeholder"><img className="mascot" src={mascot} alt="" /><strong>The best seat in the house</strong><p>Your friends’ screens will appear here.<br />Grab a snack while you wait!</p></div>
    </div><div className="screen-bottom"><span>♡ &nbsp; better together</span><span>pototo-powered ✦</span></div></section></div>
    <footer><span>Made with potatoes &amp; friendship 🥔</span><span>Keep Discord for voice · Share the fun here</span></footer>
  </main>

  return <main className="room-mode">
    <header className="room-bar">
      <a className="logo" href={window.location.pathname} onClick={(event) => { event.preventDefault(); leaveRoom() }}><span>🥔</span> pototo<span>cast</span></a>
      <div className="room-meta">
        <span className={online ? 'conn on' : 'conn'}>{online ? 'connected' : 'not connected'}</span>
        <code title="Room code">{roomId}</code>
        <button className="small" onClick={() => void copyLink()}>Copy invite link</button>
      </div>
      <label className="name-field">You are <input value={name} maxLength={24} onChange={(event) => setName(event.target.value)} aria-label="Your name" /></label>
      <div className="room-actions">
        {canShare && !sharing && <button className="primary small" onClick={() => void startSharing()}>Share your screen</button>}
        {sharing && <button className="small" onClick={() => void startSharing()}>Switch screen</button>}
        {sharing && <button className="danger small" onClick={stopSharing}>Stop sharing</button>}
        <button className="quiet small" onClick={leaveRoom}>Leave</button>
      </div>
    </header>

    {localStream && <div className={online ? 'live-banner' : 'live-banner offline'} role="status">
      <span className="live-pill"><span className="dot" />{online ? 'LIVE' : 'NOT CONNECTED'}</span>
      <span className="live-time">{elapsed(liveSince || now, now)}</span>
      <span className="live-who">{!online ? 'Your screen is captured, but nobody can see it until PototoCast reconnects.'
        : friendNames.length ? `${listNames(friendNames)} can see your screen` : 'Nobody’s here yet. Send the invite link!'}</span>
      {localStream.getAudioTracks().length === 0 && <span className="live-warn">🔇 no sound: use Switch screen → Entire screen + system audio</span>}
      {canPopOut && !badgeWindow && <button className="small" onClick={() => void popOut()}>📌 Pop out live badge</button>}
    </div>}

    <section ref={stage} className={isFullscreen ? 'stage fullscreen' : 'stage'} aria-label="Stream viewer">
      <video ref={mainVideo} className="main-video" autoPlay playsInline hidden={!current} onDoubleClick={toggleFullscreen} />
      {!current && <div className="placeholder">
        <img className="mascot" src={mascot} alt="A smiling, white-haired Lalafell in a blue cap" />
        <strong>{friends.length ? 'Nobody else is sharing yet' : 'Waiting for friends'}</strong>
        <p>{friends.length ? `${listNames(friendNames)} ${friends.length === 1 ? 'is' : 'are'} here. Their screen shows up here when they share.` : 'Send the invite link. When a friend shares, their game fills this space.'}</p>
      </div>}

      {shares.length > 1 && <div className="share-picker" role="tablist" aria-label="Whose screen to watch">
        {shares.map((share) => <button key={share.peerId} role="tab" aria-selected={share === current} className={share === current ? 'chip active' : 'chip'} onClick={() => setWatching(share.peerId)}>▶ {share.name}</button>)}
      </div>}
      {shares.length === 1 && current && <span className="now-watching">▶ {current.name}</span>}

      {needsUnmute && <button className="unmute primary" onClick={unmute}>🔊 Click for sound</button>}

      {sharing && showSelf && <figure className="self-view">
        <video ref={selfVideo} autoPlay playsInline muted />
        <figcaption className={online ? '' : 'offline'}>{online ? `● live · ${friends.length} watching` : 'not connected'}</figcaption>
        <button className="hide-self" onClick={() => setShowSelf(false)} aria-label="Hide your preview">×</button>
      </figure>}
      {sharing && !showSelf && <button className="show-self small" onClick={() => setShowSelf(true)}>Show my preview</button>}

      <div className="stage-controls">
        {current && <>
          <button className="icon" onClick={() => { setMuted(!muted); setNeedsUnmute(false) }} aria-label={muted ? 'Unmute' : 'Mute'}>{muted || volume === 0 ? '🔇' : '🔊'}</button>
          <input type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume} aria-label="Volume" onChange={(event) => { setVolume(Number(event.target.value)); setMuted(false) }} />
        </>}
        <span className="spacer" />
        <button className="icon" onClick={toggleFullscreen} aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'} title="Fullscreen (F)">{isFullscreen ? '⤡' : '⛶'}</button>
      </div>
    </section>

    <p className="status" aria-live="polite"><span className={online ? 'status-dot' : 'status-dot off'} />{status}</p>
    {canShare && !sharing && <p className="tip">🎮 For game sound on Windows, pick <b>Entire screen</b> and turn on <b>Share system audio</b>. Window shares have no sound. Works best in Chrome or Edge.</p>}

    {badgeWindow && sharing && <PopOutBadge target={badgeWindow} online={online} viewers={friendNames} since={liveSince || now} onStop={stopSharing} />}
  </main>
}
