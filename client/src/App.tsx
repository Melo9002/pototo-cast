import { useEffect, useRef, useState } from 'react'
import { Room } from './room'
import mascot from './pototo-mascot.png'

const signalingUrl = import.meta.env.VITE_SIGNALING_URL || `ws://${window.location.hostname || 'localhost'}:8787`
const canShare = typeof navigator.mediaDevices?.getDisplayMedia === 'function'
const roomIdPattern = /^[A-Za-z0-9_-]{1,64}$/

function roomFromUrl() {
  const id = new URLSearchParams(window.location.search).get('room')?.trim() ?? ''
  return roomIdPattern.test(id) ? id : ''
}

function newRoomId() {
  return crypto.randomUUID().replaceAll('-', '').slice(0, 10)
}

export default function App() {
  const [roomId, setRoomId] = useState(roomFromUrl)
  const [status, setStatus] = useState(canShare ? 'Create a room or open a shared link.' : 'Open a shared link to watch. This browser can’t share its screen.')
  const [localStream, setLocalStream] = useState<MediaStream>()
  const [remoteStream, setRemoteStream] = useState<MediaStream>()
  const [friendHere, setFriendHere] = useState(false)
  const [needsUnmute, setNeedsUnmute] = useState(false)
  const room = useRef<Room>()
  const remoteVideo = useRef<HTMLVideoElement>(null)
  const localVideo = useRef<HTMLVideoElement>(null)

  const roomUrl = roomId ? `${window.location.origin}${window.location.pathname}?room=${roomId}` : ''

  useEffect(() => {
    if (!roomId) return
    const current = new Room(roomId, signalingUrl, {
      status: setStatus,
      remoteStream: setRemoteStream,
      localStream: setLocalStream,
      friend: setFriendHere,
    })
    room.current = current
    current.start()
    return () => {
      current.leave()
      if (room.current === current) room.current = undefined
      setLocalStream(undefined)
      setRemoteStream(undefined)
      setFriendHere(false)
    }
  }, [roomId])

  useEffect(() => {
    const element = remoteVideo.current
    if (!element) return
    element.srcObject = remoteStream ?? null
    setNeedsUnmute(false)
    if (!remoteStream) return
    element.muted = false
    // Browsers block autoplay with sound until the page has been clicked; start muted then.
    element.play().catch(() => {
      element.muted = true
      setNeedsUnmute(remoteStream.getAudioTracks().length > 0)
      return element.play()
    }).catch(() => {})
  }, [remoteStream])

  useEffect(() => {
    if (localVideo.current) localVideo.current.srcObject = localStream ?? null
  }, [localStream])

  const createRoom = () => {
    const id = newRoomId()
    window.history.replaceState({}, '', `?room=${id}`)
    setRoomId(id)
  }

  const leaveRoom = () => {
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

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(roomUrl)
      setStatus('Invite link copied! Paste it to your friend on Discord.')
    } catch {
      window.prompt('Copy this invite link:', roomUrl)
    }
  }

  const unmute = () => {
    const element = remoteVideo.current
    if (!element) return
    element.muted = false
    void element.play().catch(() => {})
    setNeedsUnmute(false)
  }

  const fullscreen = () => { void remoteVideo.current?.requestFullscreen?.().catch(() => {}) }

  return <main>
    <header className="topbar"><a className="logo" href={window.location.pathname}><span>🥔</span> pototo<span>cast</span></a><span className="top-note">made for little hangouts <span>✦</span></span></header>
    <div className="layout"><section className="card">
      <p className="eyebrow"><span>✦</span> YOUR COZY CORNER OF THE INTERNET</p>
      <h1>Good games.<br /><em>Better company.</em></h1>
      <p className="tagline">Share your screen, bring a friend, and take turns. Or both stream at once. No accounts, no fuss. <span>♡</span></p>
      {!roomId && <button className="primary" onClick={createRoom}>Create a room</button>}
      {roomId && <div className="room">
        <label>Your room <code>{roomId}</code>{friendHere && <span className="friend-badge">friend is here ♡</span>}</label>
        <button onClick={() => void copyLink()}>Copy invite link</button>
        {canShare && !localStream && <button className="primary" onClick={() => void startSharing()}>Share your screen</button>}
        {localStream && <button className="danger" onClick={() => room.current?.stopSharing()}>Stop sharing</button>}
        {localStream && <button onClick={() => void startSharing()}>Switch screen</button>}
        <button className="quiet" onClick={leaveRoom}>Leave</button>
      </div>}
      {roomId && canShare && !localStream && <p className="tip">🎮 For game sound on Windows, pick <b>Entire screen</b> and turn on <b>Share system audio</b>. Window shares have no sound. Works best in Chrome or Edge.</p>}
      {localStream && localStream.getAudioTracks().length === 0 && <p className="tip">🔇 Sharing without sound. To include game audio, use <b>Switch screen</b> and pick Entire screen with system audio on.</p>}
      <p className="status" aria-live="polite"><span className="status-dot" />{status}</p>
      <div className="steps"><span><b>01</b> Make a room</span><span><b>02</b> Invite a friend</span><span><b>03</b> Take turns streaming!</span></div>
    </section>
    <section className="screen-card" aria-label="Stream viewer"><div className="screen-top"><span><i /> <i /> <i /></span><span>THE HANGOUT</span><span>✧</span></div><div className="viewer">
      <video ref={remoteVideo} autoPlay playsInline controls hidden={!remoteStream} onDoubleClick={fullscreen} />
      {!remoteStream && <div className="placeholder"><img className="mascot" src={mascot} alt="A smiling, white-haired Lalafell in a blue cap" /><strong>The best seat in the house</strong><p>Your friend’s screen will appear here.<br />Grab a snack while you wait!</p><span className="waiting">✧ &nbsp; WAITING FOR THE MAGIC &nbsp; ✧</span></div>}
      {needsUnmute && <button className="unmute primary" onClick={unmute}>🔊 Click for sound</button>}
      {localStream && <figure className="self-view"><video ref={localVideo} autoPlay playsInline muted /><figcaption>you’re live</figcaption></figure>}
    </div><div className="screen-bottom"><span>♡ &nbsp; better together</span><span>{remoteStream ? 'double-click to go fullscreen' : 'pototo-powered ✦'}</span></div></section></div>
    <footer><span>Made with potatoes &amp; friendship 🥔</span><span>Keep Discord for voice · Share the fun here</span></footer>
  </main>
}
