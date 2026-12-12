# Phone as remote, and casting

Goal: behave like YouTube's. From the native Android app or the web/PWA a signed-in user sends a video to the TV, then controls it from the phone: play/pause, seek, volume, queue, captions.

Two receivers, two mechanisms:

| | Receiver | Mechanism | Plays |
|---|---|---|---|
| (a) | Our Tizen/Android TV app | **Server-relayed remote** (this document, "Relay") | Anything the app plays, SABR included, because the TV plays it itself |
| (b) | Chromecast, DIAL/DLNA, AirPlay | **Standard cast protocols** ("Standard casting") | Only plain DASH/HLS the receiver can fetch, through `/api/castMedia` tickets |

(a) is the main road. It is the only one that can play every video, because the app on the TV runs the same player as everywhere else; (b) is a fallback for TVs that have no app.

Status of the pieces is tracked in "Delivery" at the end.

## Decisions

1. **Pair and talk through the server, not the LAN.** The TV and the phone both hold a session on the same backend (`https://yt.miro.micheledg.it`, behind the session gate). The backend relays commands. No SSDP/mDNS, no multicast, no port opened on the TV. It works across Wi-Fi client isolation, guest networks, VPN, mobile data (phone away from home), and on Tizen, which has no mDNS API for apps.
2. **Same account: no code. Other account: explicit code.** A receiver is visible to every device signed in as the same account. That is the account boundary; nobody else sees it. A device of another account can control a receiver only after the TV shows a "Link with phone" code and that code is typed on the other device (YouTube's "Link with TV code"). The code is the owner's consent.
3. **SSE for events, POST for commands.** Not WebSocket. The node adapter already serves SSE (watch party) with no new dependency, the gate and the CORS rules already cover plain HTTP routes, and a command is a small request. The client reads the stream with `fetch()` and a stream reader, not `EventSource` (see "Client transport"), so it can send `Authorization: Bearer` (Android WebView, Tizen `file://`) and works on Chromium 69.
4. **State is in memory.** Receivers, links and pairing codes live in the node process. A restart drops them; every client reconnects by itself and the receiver re-registers. Nothing is written to the database and there is no migration. Revisit only if the backend ever runs more than one process (then sticky routing, or a small table).
5. **The receiver is the source of truth.** The TV publishes its state (video, position, status, volume, captions, queue); controllers render it. Controllers never assume a command worked. This is also what makes several phones agree.
6. **Chromecast: Cast SDK default media receiver, plain URLs from our server.** Not a custom receiver app (needs a Google developer registration and a hosted page; nothing in the use case needs one). The URL is the `/api/castMedia` ticketed manifest that exists today. SABR-only videos are not castable this way and say so.

### Alternatives weighed

- **LAN discovery (SSDP/DIAL, mDNS) to our TV app.** A Tizen web app cannot open a UDP socket or advertise mDNS; Samsung's own DIAL/Smart View is for Samsung's apps. It needs phone and TV on one L2 segment, which fails on guest/isolated Wi-Fi and away from home. Rejected for (a). It stays relevant only for third-party receivers in (b).
- **YouTube Lounge API.** Works against YouTube's own TV app and the official remote; we do not run YouTube's TV app, and implementing the Lounge protocol against YouTube's servers would mean live YouTube traffic and a TOS exposure for no gain. Rejected. The relay below borrows its *shape* (screen id, pairing code, session, command stream).
- **WebSocket.** Slightly nicer duplex, but needs `upgrade` handling that SvelteKit's adapter does not expose for a route, a second authentication path, and a different gate story. SSE plus POST is enough at human command rates (a few per second at most, a seek bar throttled to ten).
- **Server-side media control (the TV polls the server).** Higher latency, no benefit.
- **Peer-to-peer (WebRTC data channel).** Needs STUN/TURN and signalling anyway, and fails under Tizen's constraints. No.

## Relay

### Roles

- **Receiver:** a device that plays. Today the TV app. It opens a *receiver stream*, keeps it open, executes commands, and publishes state.
- **Controller:** a phone, tablet or browser. It lists receivers, opens a *session stream* to one, sends commands and renders the state.

A device may be both in principle (a tablet can receive); only the TV app implements the receiver.

### Endpoints

All under `/api/user/remote`, so the existing rules apply with no new exemption: the session gate answers `401` without a session, and the Tizen CORS allowance for `/api/user/*` already covers them. Cookie or `Authorization: Bearer` identifies the user (`locals.userId`).

| Route | Who | Purpose |
|---|---|---|
| `GET  /receivers` | controller | Receivers this user may control: own account's, plus those linked by code. `{ id, name, kind, online, nowPlaying?, own }` |
| `GET  /receiver?id=&name=` | receiver | SSE. Registers (or re-registers, `id` is stable on the device) and delivers commands. First event `hello {deviceId}`; `: ping` every 25 s |
| `POST /receiver/<id>/state` | receiver | Publish state. Body is `State`. 204 |
| `POST /receiver/<id>/pairing` | receiver | Mint a pairing code (replaces the previous one). `{ code, expires }` |
| `DELETE /receiver/<id>/links` | receiver | Revoke every cross-account link |
| `POST /pair` | controller | `{ code }` -> `{ id, name }`, creates the link. One try costs the caller's budget (see Security) |
| `GET  /session/<id>` | controller | SSE. Immediately the last `state`, then every change. `receiverOffline` when the TV leaves |
| `POST /session/<id>/command` | controller | `Command`. 202 once queued to the receiver, 404 if offline |

### Messages

Defined once with zod in `src/lib/remote/protocol.ts`, used by server, TV, web and (as a spec) the native app.

```
Command  = { type: 'play' } | { type: 'pause' }
         | { type: 'seek', to: number }                 // seconds
         | { type: 'seekBy', delta: number }            // -600..600
         | { type: 'volume', level: number }            // 0..1
         | { type: 'mute', muted: boolean }
         | { type: 'captions', track: string | null }   // id from State.captions.tracks
         | { type: 'speed', rate: number }
         | { type: 'load', videoId, playlistId?, startTime?, queue?: QueueItem[] }
         | { type: 'next' } | { type: 'previous' } | { type: 'stop' }
         | { type: 'queueAdd', item: QueueItem, playNext?: boolean }
         | { type: 'queueRemove', index } | { type: 'queuePlay', index }

State    = { videoId|null, title, author, status: 'idle'|'loading'|'playing'|'paused'|'buffering'|'ended',
             position, duration, volume, muted, speed,
             captions: { tracks: [{id,label}], active: id|null },
             queue: QueueItem[], index, live: boolean }
```

Every command carries `from` (the controller's device name, set by the server from the session, never trusted from the body). Unknown fields are stripped, unknown `type` is rejected, bodies are capped at 8 KiB, strings are length-limited, `videoId` must match `^[A-Za-z0-9_-]{11}$`.

Volume on a TV is the app's player volume (the video element). The TV's hardware volume is not reachable from a web app; the phone's remote sheet shows the player volume and says nothing else.

### Pairing and visibility

```
TV (signed in)                  server                    phone
    |  GET /receiver -----------> register ----------------|
    |  POST /pairing ----------> code ABCD-EFGH (5 min)    |
    |  [shows code]                                        |
    |                                  <---- POST /pair {code} (phone, account B)
    |                           link B -> receiver (this receiver session only)
```

- **Same account.** `GET /receivers` returns the receivers whose `userId` equals the caller's. Nothing to type.
- **Other account.** `POST /pair` consumes the code and adds `controller userId -> receiver id` to the receiver's links. A link lives as long as the receiver registration (a TV restart or "Unlink" in the TV settings clears it) and at most 24 h. The owner sees the linked accounts' names on the TV and can unlink.
- **Code.** 8 characters of the Crockford-style alphabet already used by Quick Connect (no I, L, O, U), shown `ABCD-EFGH`, 40 bits, 5-minute lifetime, **single use** (consumed on a successful pair), at most one live code per receiver (a new one replaces it). Stored only as a SHA-256 hash and looked up by it, never compared as plain text.
- **Brute force.** Wrong codes cost the caller: 5 failures in 10 minutes block that user and that IP for the rest of the window (`429`). With 40 bits and that budget, guessing is not a realistic path; the lock-out exists for the unrealistic one.

### Security

- Everything is under `/api/user/*`: the gate and sessions apply unchanged, no public route is added, and the relay opens no way to reach anything but other devices of the account. Controllers cannot read a receiver they are not allowed to see: the endpoints answer `404` (not `403`) for an unknown or foreign id, so ids are not an oracle.
- A command can only do what a button on the TV can do: load a video id, move the player, edit the queue. It cannot navigate to a URL, run a script or reach `file://`; `videoId` is validated twice, at the server and at the receiver.
- The relay never carries credentials, tickets or media URLs. Chromecast tickets (below) are minted by the phone's own session and go to the Cast receiver only.
- Caps (memory is the only resource): receivers per user 10, controller streams per receiver 10, stream connections per address as the watch party (10), commands 30 per second per user, state updates 10 per second per receiver, links per receiver 10. Idle registrations drop 2 minutes after their stream closes.
- No new secret, no environment variable, nothing in the repository. The relay holds no key.
- Logs never contain codes.

### Client transport

`src/lib/remote/stream.ts` reads SSE with `fetch()` and `response.body.getReader()` and a small line parser; it reconnects with back-off (1 s doubling to 15 s) and an idle watchdog (no byte for 60 s -> reconnect). Chromium 69 (Tizen 5.5) has `fetch` streaming and `TextDecoder`; it has no `AbortSignal.timeout` and no optional chaining, so the module avoids both and the Tizen build lowers the rest. `EventSource` is not used because it cannot send an `Authorization` header (the Android WebView and the Tizen `file://` app authenticate with a bearer token) and its cross-origin cookie behaviour is the opposite of what those two hosts need. The same module serves the phone and the TV.

### The controller UI (web/PWA, native)

- **Entry point.** A "Cast" button in the header tools next to the queue and watch-party buttons (new interface), visible when the backend is the own backend. Tapping it opens the *remote sheet*.
- **Mini bar.** While connected, a bar docked above the bottom navigation (phone) or the page bottom (desktop): thumbnail, title, TV name, play/pause. Tapping it opens the sheet. It survives navigation.
- **Remote sheet** (shadcn `Sheet`, `Slider`, `Button`, `ToggleGroup`; native: `ModalBottomSheet`, Material 3 `Slider`, `IconButton`): TV name and a Disconnect action, thumbnail and title, the seek bar with elapsed/duration, play/pause, previous/next, -10 and +10, volume slider and mute, captions menu (Off plus the tracks the TV reports), speed, and the queue (reorder is out of scope; remove and play-this).
- **Devices list.** When not connected, the sheet lists the account's TVs (name, "Playing: ..." when active) and a field "Link with TV code". No explanatory paragraph.
- **Sending a video.** A "Play on TV" button on the watch page and an item in the video's menu send `load`. The web player pauses locally, as YouTube's does. The phone keeps the page: "Add to TV queue" in the video's menu sends `queueAdd`. Both appear only on the own backend, and the menu items only while a TV is connected.
- **State on the phone** is derived only from the session stream; the seek bar interpolates between updates (position + elapsed while `playing`).

### The receiver (TV app)

- The TV keeps its receiver stream open whenever it is signed in. It registers a `PlayerAdapter` when the TV player is open (play, pause, seek, volume, captions, the loaded video, the queue) and one for "no player" (a `load` navigates the app to the watch route). The command handler is the same code for Tizen and Android TV.
- Settings shows "Link with phone": the code, its countdown, and the list of linked accounts with Unlink.
- The TV publishes state on every change and once per second while playing, so a late controller catches up in at most a second.
- On Chromium 69: no `?.`, no `gap`, no `EventSource` assumption, the Tizen build keeps the module small and lowered by the existing pipeline.

## Standard casting (b)

### Chromecast and other Cast receivers

- **Protocol.** Cast v2 with the **Default Media Receiver** (`CC1AD845`), which plays DASH, HLS and progressive MP4 from a URL. No custom receiver, hence no Cast developer registration and no hosted receiver page.
- **Media.** The URL is the ticketed manifest of `/api/castMedia/manifest/<videoId>/<ticket>` (`FORK.md`, "Signed media URLs for casting"): the Chromecast has no session, the ticket names one video and lasts ten minutes, and the server rewrites the segments through the ticketed media route. Nothing new is needed on the server.
- **What cannot be cast.** SABR playback (UMP bound to the sender's PoToken) and the Android app's local proxy. The Cast button says so (`player.castUnavailable`); the relay route covers those videos when the TV is ours.
- **Android native.** Media3 `media3-cast` (`CastPlayer`) plus the Cast SDK `play-services-cast-framework`, with `OptionsProvider` naming the default receiver. A `MediaRouteButton` in the player top bar and an `androidx.media3.session` notification give the standard lock-screen and notification controls for free. The Cast SDK ships Google Play services dependencies; the F-Droid-style build flavour (if one is ever made) drops it. The CastPlayer plays the same ticketed manifest, not the in-app stream.
- **Web/PWA.** Today the app uses the browser's Remote Playback API, which Chrome maps to Cast targets. That is what exists and what we keep: it needs no script from a third party. The Cast **sender SDK** (`cast_sender.js` from gstatic) would add queue and `RemotePlayer` state, but loads a Google script into every page; only worth it if Remote Playback proves too thin. The decision is deferred and listed under "Open".
- **Control.** A Cast session is controlled by the platform: the Cast SDK's expanded controller on native, and Chrome's own controls on the web. We do not duplicate that UI; the remote sheet is for our TV.

### DIAL / DLNA / AirPlay

- **DIAL** launches a *named app* on the TV (YouTube, Netflix); there is no "play this URL" in it. A DIAL launch of our Tizen app would only open it, and it needs SSDP, which a browser cannot do. Not built.
- **DLNA/UPnP AVTransport** (`SetAVTransportURI` + `Play`) can play a URL on many TVs, including Samsung's, with no app. It requires LAN access from the sender, SOAP over HTTP to the TV, and SSDP discovery. From a browser it is impossible; from Android it is possible (`jUPnP`) but plays a stream the TV fetches itself, so it needs the same ticketed plain URL. It is a later, separate decision; the Cast road already covers the "no app on the TV" case for Chromecast users.
- **AirPlay** works through the existing Remote Playback path in Safari. Nothing to build.

## Delivery

Built in the fork (`feat-remote`):

1. This design.
2. Server relay: `src/lib/server/remote/relay.ts` (pure, in memory), the plumbing in `src/lib/server/remote/index.ts`, the routes under `src/routes/api/user/remote/`. One hook in `src/hooks.server.ts`: `/api/user/remote/pair` joins the moderate rate-limit group.
3. Client library `src/lib/remote/`: `protocol.ts` (zod messages, shared by server and clients), `sseParser.ts`, `stream.ts` (fetch-based SSE with back-off and an idle watchdog), `client.ts`, `controller.ts` (the phone's store), `receiver.ts` (the TV's side).
4. Web/PWA controller UI, new interface only: `src/lib/newui/remote/` (sheet, mini bar, "Play on TV" button), a header/profile-menu entry, "Play on TV" and "Add to TV queue" in the video menu. en + it strings under `remote.*`. The old (beercss) interface has no entry point.
5. TV receiver (Tizen and Android TV share it): `src/lib/tv/remote.ts`, `src/lib/tv/LinkPhone.svelte` (Settings, "Link with phone"), and the player adapter in `src/lib/tv/Watch.svelte`.
6. Tests: `test/remote-relay.test.ts` (relay, limits, pairing, protocol), `test/remote-sse-parser.test.ts`, and `e2e/remote.e2e.mjs` (`npm run test:e2e:remote`): the real node backend with SQLite, a TV browser (1920x1080, Tizen user agent, the TV interface) and phones (390 px, new interface), Invidious fully mocked. A second account is refused until the TV shows a code and is linked once; the phone then casts a video, pauses, seeks (+10 and the bar), mutes, changes volume and captions, and plays a queued video. It needs ffmpeg and `playwright-core`; it is not part of `npm test`.

Not done here: the native app (separate repository; it follows the protocol above), Chromecast on native (Media3 cast), the optional Cast sender SDK on the web, DLNA. Controllers in the old interface. A phone cannot change the TV's hardware volume (only the player's).

Known limits of the first version: the relay is in memory, so a server restart drops cross-account links (TVs and phones reconnect by themselves); the TV shows no per-account names of linked phones, only how many; the queue is the app's up-next queue (no reordering from the phone).

## Open (the owner decides)

- Whether to load the Google Cast **sender SDK** on the web (queue and status for Chromecast, at the cost of a Google script) or keep Remote Playback only.
- Whether cross-account links should survive a TV restart (today they do not: the owner re-confirms with a new code).
- Whether the remote sheet should show linked controllers' names on the TV permanently, or only in settings.
