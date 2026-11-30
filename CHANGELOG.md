# What's new in PototoCast

## 1.1 — "Comfier couch" (proposed, pending review)

A more polished version of the same little app: easier to understand, clearer about what's really happening on the network, and kinder to slow internet. Still no accounts, still potato-powered. 🥔

### For everyone

- **A fresh coat of paint.** A clearer landing page that explains PototoCast in one glance, a "paste your invite link" box, and a room where the stream takes center stage. When you're the only one sharing, your own stream fills the screen instead of an empty waiting card.
- **Pick your quality:** 720p or 1080p, at 30 or 60 fps. Change it while live, without picking your screen again. PototoCast remembers your choice.
- **Honest "who's watching".** The LIVE bar only says a friend is watching once your video is measurably flowing to them. Friends who are still connecting or watching someone else are shown separately. If the PototoCast server is unreachable, it says **NOT CONNECTED**.
- **Connection details.** A signal indicator in the top bar (Great / Okay / Rough), and a details panel with real measurements: resolution, frame rate, bitrate, round trip, packet loss, direct or relayed.
- **Better with friends.** In rooms with several sharers, screens you're not watching pause, so nobody's upload is wasted, and the upload budget is shared fairly between real viewers.
- **Lock the room** once everyone's in, so a leaked link can't let anyone else join.
- **Smarter sound tips.** PototoCast notices when you share a window (no sound possible) or forget "Share system audio", and tells you how to fix it. Viewers see "No sound in this stream" instead of guessing. The Discord-echo tip appears once, not forever.
- **Fullscreen that gets out of the way:** controls fade after a moment and return when you move the mouse. Press **F** for fullscreen and **M** to mute.
- **Português (BR)!** Switch language on the landing page or in Settings.
- **Little delights:** Pototo hops when a friend joins, a sparkle celebrates your first connection, and friendly messages when the couch is full or the door is locked.
- **Phones:** watching on a phone is much nicer, in portrait or landscape.

### Under the hood

- Switching screens or stopping and restarting no longer piles up connection pieces; each friend's connection reuses one video and one audio sender.
- Fixed a race where both browsers could open the connection at the same moment after a reconnect, leaving the stream stuck on "connecting".
- Reconnects faster after Wi-Fi drops or a laptop wakes up (heartbeat, instant retry on network return, automatic ICE restart).
- The direct connection is set up as soon as a friend arrives, so streams start faster.
- Room links now carry 128 random bits.
- The signaling server validates and cleans every message, limits floods, caps connections per address and supports `ALLOWED_ORIGINS`.
- The mascot image is 94% smaller (1.85 MB PNG → 112 KB WebP) with no visible difference.
- New unit tests, more server tests, and browser integration tests that drive real Edge windows.

### Upgrading

Website and signaling server should be updated **together**: deploy the Pages site and redeploy the Render service, then ask friends to refresh any open PototoCast tabs. Old 1.0 tabs and the 1.1 server may not get along perfectly.

## 1.0

The original: two-way rooms for up to 6 friends, theater view, live badge, Render one-click deploy.
