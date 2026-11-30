<p align="center">
  <img src="client/src/pototo-mascot.webp" width="180" alt="Pototo, the PototoCast mascot: a smiling white-haired Lalafell in a blue cap, sitting cross-legged" />
</p>

<h1 align="center">🥔 PototoCast</h1>

<p align="center"><b><i>Good games. Better company.</i></b></p>

<p align="center">
  <a href="https://melo9002.github.io/pototo-cast/"><b>▶ Open PototoCast</b></a>
  &nbsp;·&nbsp; <a href="#how-it-works">How it works</a>
  &nbsp;·&nbsp; <a href="#putting-it-online">Host your own</a>
  &nbsp;·&nbsp; <a href="CHANGELOG.md">What's new</a>
</p>

PototoCast is a tiny, browser-based way to stream your game to friends, and let them stream back. Keep talking on Discord; PototoCast handles the picture and the game sound. No accounts, no downloads, no video stored anywhere.

Made because Discord screen sharing was blocked in Brazil. 😤

## What it does

1. **Create a room.** You get a private invite link.
2. **Invite friends.** Paste the link in your Discord chat; they just click it.
3. **Share your game.** Pick **Entire screen** and turn on **Share system audio** for game sound.

- **Two-way and small groups:** up to 6 people per room (you + 5 friends). Anyone can share, several people can stream at once, and viewers pick whose screen to watch.
- **Quality you choose:** 720p or 1080p, 30 or 60 fps, changeable while you're live without picking your screen again. Your choice is remembered.
- **Honest live status:** the LIVE bar says who is *actually receiving* your stream (measured), who is still connecting, and who is watching someone else. If PototoCast loses its server, it says **NOT CONNECTED** instead of pretending.
- **A pop-out live badge** (Chrome/Edge): a tiny always-on-top window with your live time, who's watching and a Stop button, so you can see you're live while playing.
- **Theater view:** the stream fills the window; press **F** or double-click for fullscreen (controls tuck themselves away), **M** to mute.
- **Connection details:** a friendly signal indicator, plus a details panel with real WebRTC measurements (resolution, frame rate, bitrate, round trip, packet loss, direct or relayed).
- **Lock the room** once everyone's in, so a leaked link can't let anyone else join.
- **English and Português (BR).**

Only the game picture and game sound are streamed. PototoCast never asks for your microphone, so voice stays on Discord.

There are no accounts, profiles, databases, or video archives.

## How it works

PototoCast has three moving parts. Only one of them, the tiny signaling server, is something you host yourself.

```mermaid
flowchart TB
    Pages["🌐 GitHub Pages<br/>the website files"]
    Signal["🥔 Signaling server<br/>on Render (free)"]
    STUN["STUN server<br/>(public)"]

    subgraph Friends["Your browsers"]
        direction LR
        You["💻 You"]
        Friend["💻 Friend"]
        You <== "4. 🎮 game video + sound<br/>(WebRTC, direct, encrypted)" ==> Friend
    end

    Pages -- "1. loads the page" --> Friends
    Friends <-- "2. who's here?<br/>(WebSocket)" --> Signal
    Friends -. "3. what's my public address?" .-> STUN
```

If a strict network blocks the direct connection, an optional **TURN** relay can carry the video instead. You only need one if some friends can never connect.

1. **GitHub Pages** only serves the website: HTML, JavaScript, the mascot. It never sees your stream.
2. **The signaling server** is a matchmaker. It keeps a list of who is in which room and passes short connection notes between browsers. It holds no video, no accounts and no history, and it forgets a room when everyone leaves.
3. **STUN** tells each browser its public internet address, so browsers behind home routers can find each other.
4. **WebRTC** then carries the game picture and sound **directly between browsers**, encrypted.

### Joining a room and starting a stream

```mermaid
sequenceDiagram
    autonumber
    participant A as 💻 You
    participant S as 🥔 Signaling server
    participant B as 💻 Friend

    A->>S: join room "a1b2c3"
    S-->>A: joined (your id)
    Note over A: Copy invite link → paste in Discord
    B->>S: join room "a1b2c3"
    S-->>B: joined (friend's id)
    S-->>A: peer-ready: friend is here
    S-->>B: peer-ready: you are here (be "polite")
    A->>S: hello "Melo" (to friend)
    S->>B: hello "Melo"
    Note over A: You click Share your screen<br/>and pick Entire screen + system audio
    A->>S: offer (what I can send)
    S->>B: offer
    B->>S: answer (what I can receive)
    S->>A: answer
    A->>S: network candidates (possible routes)
    S->>B: network candidates
    A->>B: 🎮 video + game sound, direct (no server)
```

The server relays only the small notes in steps 1 to 14. Once both browsers agree, the stream (step 15) goes straight between them.

Two details keep this reliable. The person already in the room always opens the connection (with a tiny data channel, so the direct link is ready before anyone shares). The newcomer waits for that first exchange before adding its own screen. After that, if you both click **Share** at the same moment, the "polite" browser (whoever joined second) gives way, following the WebRTC [perfect negotiation](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Perfect_negotiation) pattern.

### Rooms with several friends

There is no central video server. Every pair of people in a room gets its own direct connection (a "mesh"):

```mermaid
flowchart LR
    Melo["🎮 Melo (sharing)"]
    Ana["👀 Ana<br/>watching Leo"]
    Leo["🎮 Leo (sharing)"]
    Bia["👀 Bia<br/>watching Melo"]

    Melo == "Melo's game" ==> Bia
    Melo <== "both games" ==> Leo
    Leo == "Leo's game" ==> Ana
    Melo -. "paused: Ana isn't watching" .-> Ana
    Leo -. "paused: Bia isn't watching" .-> Bia
    Ana --- Bia
```

- Anyone can share, and several people can share at once. Viewers choose whose screen to watch.
- **Unwatched copies pause.** Your browser tells each sharer whether you're watching them; a sharer's copy for someone watching another screen stops sending entirely, so it doesn't eat anyone's upload or download.
- A sharer uploads **one copy per actual viewer**, so PototoCast splits your upload budget across them (see [Quality and upload](#quality-and-upload)).
- This is why rooms stop at 6 people. For bigger groups you would need a media server (an SFU), which costs real money to run.

### Staying connected

Free Render servers fall asleep after about 15 minutes without visitors, and Wi-Fi drops happen. The page copes on its own:

```mermaid
stateDiagram-v2
    [*] --> Connecting: open room link
    Connecting --> Connected: server answers
    Connecting --> Retrying: server asleep or unreachable
    Retrying --> Connecting: wait 1s, 2s, 4s, 8s, then every 15s
    Connected --> Retrying: connection lost
    Retrying --> Connecting: network back / tab woke up (retry now)
    Connected --> [*]: Leave
```

- While it's **Retrying**, the LIVE badge honestly says **NOT CONNECTED**, because nobody can see you until the page reconnects.
- On the first try, the page also pings the server's `/health` address, which starts waking a sleeping Render server early. The first visitor after a quiet spell may wait up to a minute.
- Once you're back, the server reintroduces everyone and streams resume. Nobody needs to refresh.
- Both sides check each other: the server pings every connection every 25 seconds and removes people whose laptop closed, and the page pings the server every 15 seconds (and right away when the tab wakes up), so a laptop waking from sleep reconnects instead of sitting on a dead connection.
- If the direct video connection itself breaks (Wi-Fi change, wake from sleep), PototoCast asks for fresh network routes (an "ICE restart") without involving anyone.

### Where things live in the code

| File | What it does |
| --- | --- |
| `client/src/App.tsx` | Top level: language, name, quality, landing vs. room |
| `client/src/Landing.tsx` | The landing page and invite-link box |
| `client/src/RoomView.tsx` | The room: top bar, LIVE strip, hints, panels, toasts |
| `client/src/Stage.tsx` | The stream itself: picker, your preview, volume, fullscreen |
| `client/src/Panels.tsx` | Settings and connection-details panels |
| `client/src/room.ts` | Being in a room: reconnects, one connection per friend, who watches whom, stats |
| `client/src/webrtc.ts` | One WebRTC connection: senders, negotiation, quality and pause controls |
| `client/src/quality.ts` | Quality presets, bitrate caps, upload budget math |
| `client/src/stats.ts` | Turning WebRTC statistics into human-sized numbers |
| `client/src/signaling.ts` | Talking to the signaling server over WebSocket, with a heartbeat |
| `client/src/rooms.ts` | Room links: making (128-bit ids), reading and recognizing them |
| `client/src/ui.tsx` | Small shared pieces: mascot, signal bars, toasts, sheets |
| `client/src/i18n.ts` | English and Brazilian Portuguese text |
| `client/src/LiveBadge.tsx` | The pop-out always-on-top LIVE badge (Chrome/Edge) |
| `server/src/index.ts` | The signaling server: rooms, locks, introductions, validated relaying, `/health` |
| `render.yaml` | One-click Render setup for the server |
| `.github/workflows/deploy-pages.yml` | Builds the website and publishes it to GitHub Pages on every push |

## Quality and upload

Pick quality in **⚙ Settings** or with the `1080p60 ▾` chip next to the Share button. You can change it while live; there's no need to pick your screen again.

| Preset | Video bitrate cap (one viewer) | Good for |
| --- | ---: | --- |
| 720p · 30 fps | 2.5 Mbps | Slow upload, calm games |
| 720p · 60 fps | 4 Mbps | Action games on modest internet |
| 1080p · 30 fps | 5 Mbps | Strategy, menus, readable text |
| 1080p · 60 fps | 8 Mbps | Action games on good internet (default) |

How it's applied:

- **The capture itself is aimed at the preset** (`getDisplayMedia` / `applyConstraints` with maximum width, height and frame rate), so the browser doesn't capture 4K just to throw most of it away.
- **The encoder enforces it too** (`RTCRtpSender.setParameters`: `maxBitrate`, `maxFramerate`, and `scaleResolutionDownBy` when the capture couldn't be resized). The scale factor is computed from the capture's real size, keeps the aspect ratio (ultrawide and 16:10 screens keep their shape) and never upscales.
- At 60 fps the browser is told to **keep the frame rate and drop resolution** when the network struggles; at 30 fps it balances both.
- These are **upper bounds, not promises.** WebRTC's congestion control still lowers quality when your connection can't keep up, and that's a good thing. The connection-details panel shows what's really happening, including "limited by bandwidth/CPU" when the browser reports it.

**Upload budget.** Each viewer gets their own copy, so PototoCast spreads an upload budget (⚙ Settings → Upload limit: Low 5 / Normal 12 / High 25 Mbps) across the people actually watching you. One viewer gets the full preset cap; more viewers each get `budget ÷ viewers`, never more than the cap and never below 1.2 Mbps. For example, 1080p60 on Normal: 1 viewer → 8 Mbps, 2 → 6 Mbps each, 4 → 3 Mbps each. Friends watching someone else don't count, because their copy is paused. If your internet struggles, pick a lower preset or a lower upload limit.

## Privacy and room security

- **The invite link is the key.** Room links contain 128 random bits (22 characters), so they can't be guessed, but **anyone who has the link can join** until you lock the room. Share it like you'd share a Discord invite, not publicly.
- **Lock the room** (⚙ Settings → Lock room) once everyone's in: nobody new can join, even with the link. The lock disappears when the room empties.
- **Nobody sees your screen until you choose to share** through your browser's own picker, and you can stop at any time (Stop, the browser's sharing bar, or the pop-out badge). PototoCast never requests your microphone or camera.
- **Video doesn't touch PototoCast's server.** It goes directly between browsers, encrypted by WebRTC (DTLS-SRTP). The signaling server only passes small connection notes; it validates them, forwards only known fields, rate-limits floods, caps connections per address and keeps nothing after a room empties.
- **Connection details are visible to friends.** Like any direct WebRTC connection, people in your room can learn your public IP address. If that matters to you, use a TURN relay or only invite people you trust.
- **Public configuration:** `VITE_SIGNALING_URL` and any TURN settings are compiled into the public website. Don't put secrets there. TURN credentials in a static site are visible to anyone; prefer short-lived credentials if your TURN provider offers them.
- The page tells browsers not to send its address (with your room link) to other sites (`referrer: no-referrer`).

Optional server settings for operators: `MAX_ROOM_SIZE` (default 6), `MAX_ROOMS` (2000), `MAX_SOCKETS_PER_IP` (20), `MESSAGES_PER_SECOND` (50) and `MESSAGE_BURST` (200), and `ALLOWED_ORIGINS` (a comma-separated list such as `https://melo9002.github.io`; empty allows any site).

## Run it locally

You need [Node.js](https://nodejs.org/) 22+ with npm.

```powershell
git clone https://github.com/Melo9002/pototo-cast.git
cd pototo-cast
npm install
npm run dev
```

Open the Vite address printed in the terminal, usually `http://localhost:5173`.

For a friend on the same Wi-Fi network, start Vite with `npm run dev --workspace client -- --host` and send them your LAN address. The page connects to the signaling server on the same host at port 8787 automatically. Note that browsers only allow screen sharing on `localhost` or HTTPS, so on the LAN your friend can watch but not share back. Use the GitHub Pages version for two-way streaming.

### Tests

```powershell
npm test
```

Unit tests (quality math, invite links) and signaling-server tests (rooms, locks, validation, flood limits).

```powershell
npm run test:e2e
```

Browser integration tests. They drive real Microsoft Edge windows through `playwright-core` (set `PW_CHANNEL=chrome` to use Chrome), with a real signaling server and dev server. Each simulated friend gets a **synthetic, silent screen** (an animated canvas), because automated browsers can't click the screen picker. One extra test shares a real browser tab through the genuine `getDisplayMedia`. Everything runs on one computer over localhost, so these tests don't prove behavior across real home networks.

```powershell
npm run screenshots -- docs/screenshots/after
```

Takes screenshots at desktop, laptop, narrow and phone sizes (with `npm run dev` running).

## Putting it online

**Does it work on GitHub Pages? Yes, plus one tiny server.** GitHub Pages only hosts static files, so it can serve the website but cannot run the small signaling server that introduces two browsers to each other. That server needs its own free host (Render works; see below). Until it exists and `VITE_SIGNALING_URL` is set, the published site will just say it can't reach the server.

The frontend can live on GitHub Pages; the signaling server needs its own Node-compatible host.

1. Deploy the `server/` folder to a host that supports Node and WebSockets.
2. Give it a public secure address, for example `wss://signal.example.com`.
3. In GitHub, add an Actions variable named `VITE_SIGNALING_URL` with that `wss://` address.
4. In repository settings, enable **Pages → GitHub Actions**. Pushing to `main` builds and deploys the frontend automatically.

The included workflow assumes the GitHub repository is named `pototo-cast`.

### Deploy signaling on Render (one click)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Melo9002/pototo-cast)

1. Click the button above and sign in to Render with GitHub. It reads the included `render.yaml` and sets up a free service called `pototo-cast-signaling`; just confirm it.
2. When the service shows **Live**, copy its `https://…onrender.com` address and change `https://` to `wss://`.
3. In GitHub, open **Settings → Secrets and variables → Actions → Variables** and add `VITE_SIGNALING_URL` with that `wss://` address. It is public configuration, not a secret.
4. Open **Actions → Deploy frontend to GitHub Pages → Run workflow**. Done! Share your Pages link.

> Made your own copy of PototoCast? Point the button at your repository by changing the `repo=` part of its link to your GitHub URL. Or skip the button: in Render choose **New → Blueprint** and pick your repository.

Render's free service can sleep after inactivity, so the first connection may take up to a minute. The site wakes it up and keeps retrying on its own. The signaling server needs a single instance because rooms are held in memory. A TURN server is still optional and separate.

If Render doesn't pick up a new commit within a few minutes, open the **pototo-cast-signaling** service and use **Manual Deploy → Deploy latest commit**. Website and server updates that change the signaling messages should go live together; anyone with an old tab open should refresh.

> **Easy mode for friends:** once the GitHub Pages deployment has finished, send them your Pages address (normally `https://melo9002.github.io/pototo-cast/`). They never need Node, npm, or a download, only a modern browser. You still need to configure the signaling address first, otherwise the website cannot connect people into a room.

## A tiny but important networking note

- Production needs HTTPS for browser screen capture; GitHub Pages provides it.
- The signal server must use **`wss://`** in production, not `ws://`.
- PototoCast includes a STUN server to help most home connections meet each other.
- Some office, mobile, university, or restrictive networks cannot make a direct WebRTC connection. For reliable sharing everywhere, add a TURN server (for example, self-hosted coturn or a hosted TURN service). Set the Actions variables `VITE_TURN_URLS` (comma-separated), `VITE_TURN_USERNAME` and `VITE_TURN_CREDENTIAL`, then redeploy. TURN relays video only when necessary, so it needs bandwidth, and these values are visible in the public site. The connection-details panel shows whether each friend's connection is **Direct** or **Relayed (TURN)**.
- A room holds up to 6 people (change `MAX_ROOM_SIZE` on the server). With a slow upload, smaller rooms look better. 🛋️

## Browser notes

**Use Chrome or Edge (or another Chromium browser) on a computer to share.** Anyone can *watch* in any modern browser, including phones.

| Sharing from | Game picture | Game sound |
| --- | --- | --- |
| Chrome / Edge on Windows, **Entire screen** | ✅ | ✅ turn on **Share system audio** |
| Chrome / Edge, a **browser tab** | ✅ | ✅ that tab's sound only |
| Chrome / Edge, a single **window** | ✅ | ❌ browsers can't capture one window's sound |
| Chrome / Edge on macOS, Entire screen | ✅ | depends on browser and macOS version; tab audio always works |
| Firefox | ✅ | ❌ |
| Safari / phones | limited or none | ❌ |

PototoCast notices what you picked: if you share a window or forget to tick system audio, it tells you how to get sound; viewers see "No sound in this stream" instead of wondering.

**Heads-up about Discord echo:** "system audio" is everything your PC plays, including your friends' voices from Discord, so they may hear themselves with a delay. To avoid that, send Discord's output to a different device than your default one (Discord → Voice & Video → Output Device), for example your headset while the game uses the default speakers, or vice versa. Only the default device is captured. PototoCast shows this tip once, the first time you share with sound.

Browsers start the video muted if they block autoplay with sound; click **🔊 Click for sound** when it appears.

## Stack

- React + Vite + TypeScript
- WebRTC for browser-to-browser video
- WebSocket (`ws`) for signaling
- GitHub Pages for the static frontend
- `playwright-core` (development only) for browser tests and screenshots

---

<p align="center">Made with potatoes, friendship, and a minor grudge against blocked screen sharing. 🥔</p>
