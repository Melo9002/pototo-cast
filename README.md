# 🥔 pototo-cast

> A lightweight, browser-based peer-to-peer screen-sharing app for sharing gameplay with friends — no accounts, no Discord video stream required.

Made because Discord screen sharing was blocked in Brazil. 😤

**PototoCast** is the tiny companion to your voice chat: keep talking on Discord, then use a private link to show your game, screen, tab, or application directly in your friend’s browser.

## What it does

1. Create a temporary room.
2. Copy the room link and send it to a friend.
3. Choose what to share using your browser’s normal screen picker.
4. Your friend opens the link and watches — that’s it. ✨

It works both ways and for small groups: up to 6 people per room (you + 5 friends). Anyone can share their game, take turns, or several people can stream at once; viewers pick whose screen to watch. If someone leaves or their connection hiccups, they come back with the same link; nobody needs to refresh.

Inside a room the stream fills the window: press **F** or double-click for fullscreen, and use the volume slider on the stream. While you share, a red **LIVE** bar shows how long you’ve been live and who can see you, and the browser tab says 🔴 LIVE. In Chrome and Edge, **📌 Pop out live badge** opens a tiny always-on-top window with the same info and a Stop button, so you can see you’re live while playing. It shows over borderless/windowed games; exclusive fullscreen games may cover it.

Only the game picture and game sound are streamed. PototoCast never asks for your microphone, so voice stays on Discord.

There are no accounts, profiles, databases, or video archives.

## How it works

```text
GitHub Pages (the website) ── WebSocket ── signaling server
          │                                      │
          └──── WebRTC screen video, browser ↔ browser ────┘
```

The signaling server only helps both browsers find and connect to each other. When a direct connection works, the screen video travels between browsers instead of through PototoCast’s server.

## Run it locally

You need [Node.js](https://nodejs.org/) 22+ with npm.

```powershell
git clone https://github.com/Melo9002/pototo-cast.git
cd pototo-cast
npm install
npm run dev
```

Open the Vite address printed in the terminal—usually `http://localhost:5173`.

For a friend on the same Wi-Fi network, start Vite with `npm run dev --workspace client -- --host` and send them your LAN address. The page connects to the signaling server on the same host at port 8787 automatically. Note that browsers only allow screen sharing on `localhost` or HTTPS, so on the LAN your friend can watch but not share back. Use the GitHub Pages version for two-way streaming.

## Putting it online

**Does it work on GitHub Pages? Yes, plus one tiny server.** GitHub Pages only hosts static files, so it can serve the website but cannot run the small signaling server that introduces two browsers to each other. That server needs its own free host (Render works; see below). Until it exists and `VITE_SIGNALING_URL` is set, the published site will just say it can’t reach the server.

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

Render's free service can sleep after inactivity, so the first connection may take up to a minute. The site wakes it up and keeps retrying on its own. This prototype needs a single instance because rooms are held in memory. A TURN server is still optional and separate.

> **Easy mode for friends:** once the GitHub Pages deployment has finished, send them your Pages address (normally `https://melo9002.github.io/pototo-cast/`). They never need Node, npm, or a download—only a modern browser. You still need to configure the signaling address first, otherwise the website cannot connect people into a room.

## A tiny but important networking note

- Production needs HTTPS for browser screen capture—GitHub Pages provides it.
- The signal server must use **`wss://`** in production, not `ws://`.
- PototoCast includes a STUN server to help most home connections meet each other.
- Some office, mobile, university, or restrictive networks cannot make a direct WebRTC connection. For reliable sharing everywhere, add a TURN server (for example, self-hosted coturn or a hosted TURN service). Set the Actions variables `VITE_TURN_URLS` (comma-separated), `VITE_TURN_USERNAME` and `VITE_TURN_CREDENTIAL`, then redeploy. TURN relays video only when necessary, so it needs bandwidth, and these values are visible in the public site.
- A room holds up to 6 people (change `MAX_ROOM_SIZE` on the server). There’s no media server, so each sharer uploads a separate copy to every friend; PototoCast lowers the quality per viewer as the room grows (8 Mbps for one friend, down to 2.5 Mbps each). With a slow upload, smaller rooms look better. 🛋️

## Browser notes

**Use Chrome or Edge (or another Chromium browser) to share.** Anyone can *watch* in any modern browser.

| Sharing from | Game picture | Game sound |
| --- | --- | --- |
| Chrome / Edge on Windows | ✅ | ✅ pick **Entire screen** and turn on **Share system audio** |
| Chrome / Edge, a browser tab | ✅ | ✅ tab audio |
| Chrome / Edge, a single window | ✅ | ❌ browsers can’t capture one window’s sound |
| Firefox | ✅ | ❌ |
| Safari / phones | limited or none | ❌ |

**Heads-up about Discord echo:** “system audio” is everything your PC plays, including your friends’ voices from Discord, so they may hear themselves with a delay. To avoid that, send Discord’s output to a different device than your default one (Discord → Voice & Video → Output Device), for example your headset while the game uses the default speakers, or vice versa. Only the default device is captured.

Streams aim for up to 60 fps and are tuned for motion rather than crisp still text. Browsers start the video muted if they block autoplay with sound; click **🔊 Click for sound** when it appears. Double-click the video for fullscreen.

## Stack

- React + Vite + TypeScript
- WebRTC for browser-to-browser video
- WebSocket (`ws`) for signaling
- GitHub Pages for the static frontend

---

Made with potatoes, friendship, and a minor grudge against blocked screen sharing. 🥔
