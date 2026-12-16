# Parity gaps against YouTube, 2026-12-14

State after rounds 1 to 10 of the live sessions (`docs/tv-live-session-2026-12-14.md`). Gaps are
ranked by what the owner would notice first. Impact is for a daily user of one account; effort is
S (a day or less), M (a few days), L (a week or more). "Blocked" says whether Invidious or YouTube
itself prevents the feature, as far as is known today; a gap marked "not audited" has not been
compared against youtube.com yet and may not be a gap at all.

## Web, desktop and mobile

| # | Gap | Impact | Effort | Blocked by |
|---|---|---|---|---|
| 1 | Channel Home and Community tabs. The page has Videos, Shorts, Live, Playlists and About. | Medium | L | Yes: Invidious has no such tabs; YouTube.js could parse them but they change often |
| 2 | Live chat on streams. | Medium | L | Partly: Invidious has none; YouTube.js can read it, posting needs a YouTube login |
| 3 | Posting or liking comments, and a real Like or Subscribe on the YouTube account. Likes and Watch later are local playlists by design, so YouTube never learns of them. | Medium | n/a | Yes: no YouTube sign-in in this product |
| 4 | End screens and info cards. | Low | M | Partly: YouTube.js exposes end screens, Invidious does not |
| 5 | History search covers only the loaded pages. **Done in round 12**: it now reads on through the whole history. | none | done | No |
| 6 | Push notifications for new uploads (the bell sets Home weight only). | Medium | L | No, but needs web push on the backend and a PWA install |
| 7 | Mini player, theatre and speed keys are in. Not exercised live: the mini player on a phone, and dragging it. | Low | S | No |
| 8 | Playlist management. **Round 12**: videos can be removed from an owned playlist (Select, then Remove). Still missing: reorder and rename on Materialious playlists. | Low | M | Partly: Invidious cannot reorder |
| 9 | Search: no voice button (accepted), no "Features" filters beyond what Invidious offers. | Low | S | Yes for the filters |
| 10 | The player waits at most 300 ms for the saved watch position. A position that arrives later is applied as a seek with the usual "resumed at" notice, unless the user sought or more than 4 s played; history saves are held back until it settles, so a 0 never overwrites the stored progress. The position fetch now leaves marks per step (`history-key-start`, `history-key`, `history-hash`, `history-response`, `history-decrypted`, `history-late`). Measured: a production r9 signed-in load showed the position fetch at 0.25 s (request 711 to 960 ms) and `player-load` at 716 ms, so the 8.8 s stall seen earlier did not reproduce and its step is not proven; the cap bounds it whatever the cause. Mock harness unchanged. | Cap and late seek: unit tests only, not exercised against a slow backend. |
| 11 | The saved-position wait now starts with the load, so whatever else comes first (the SABR session, the manifest fetch through the server) counts against the same 300 ms instead of adding to it. The mock harness gained `--account 1 --history MS --historyProgress S --length S`; with the history answer held 5 s, `shaka-attached` 1296 ms, `player-load` 1655 ms (cap fires), and the late seek lands (notice at 8 s). A jump of more than 1.5 s counts as the viewer's own seek; the player's start-up seeks no longer block the late seek. Server: the schema sync and migrations ran inside the first request, and again inside every request that arrived while they ran; they now run once, at server start, behind one shared promise, and requests over 1.5 s log route, status, duration and the longest event-loop stall of the last 10 s. Measured locally: one jsdom BotGuard mint takes 848 ms and stalls the loop at most 127 ms; the orphan sweep on a 300k-row history table takes 28 ms and a lookup 5 ms, so neither explains a 4.2 s answer, and the cause of that one is not proven. | Server: the first slow-request log lines after a deploy name the cause (look for `[Server] slow` and `[Server] database ready in`). |
| 12 | Cause of the stalls right after a deploy: an endpoint's module loads on the first request that reaches it, and that load is synchronous. The first `/api/poToken` pulls in jsdom (548 ms here), and the server answers nothing meanwhile, history and chunk requests included, which is why the history response, the manifest-side waits and every timer end together. On a production build a ping sent during the first poToken request waited 671 ms; the server now loads every `/api` endpoint at start (1.26 s at boot, database included) and the same ping waits 123 ms. The slow-request log names the proxied host and the first two path segments; an upstream that does not answer in 10 s now gives 504, not 500. New marks: `sabr-ready`, `manifest-fetched`, `longtask <ms> from <t>` (page thread blocked 200 ms or more) and `history-net` (queued, server and body time of the position request). A signed-in load of the live r11 build well after its deploy showed no stall: position request 0.1 s, no waits at all. | Boot takes about 1.3 s longer. The NAS figure is not measured: look for `[Server] endpoints loaded in` in the container log. |
| 10 | Captions: on-screen indicator and toggle are in; auto-translate captions. Not audited. | Low | M | Partly |

## Web rounds, 2026-12-15 (web-r1 to web-r3)

Overnight rounds on web desktop, mobile web and the installed PWA. Evidence is from Playwright on
the mocks (`scripts/webr*.mjs`, one JSON line per check) unless a row says live.

| Round | Item | State |
|---|---|---|
| 1 | Watch description keeps every time as a seek link (Invidious jump links, watch links, bare `12:30` up to the video length); before, a lone time or one inside a sentence was dropped | Done, click seeks 0 to 60 s |
| 1 | `?` opens a keyboard shortcuts dialog (also in the profile menu on wide screens); rebound keys show their new caps | Done |
| 1 | Subscriptions: the new-upload ring clears when the channel page is opened, new channels sort first, the Channels list shows the same dot | Done |
| 1 | Pull to refresh on Home and Subscriptions on touch devices (the shell scrolls in its own container, so the browser's own never fired) | Done, short pull 0 requests, full pull 1 |
| 1 | Home skeleton cards while the first feed page and sources load | Done |
| 1 | Install app entry in the profile menu from `beforeinstallprompt` | Done, prompt fires once |
| 1 | axe-core on nine pages, phone and desktop: serious or critical 0 (was Search filters, History, Settings list, header tooltip label) | Done; moderate `page-has-heading-one` and `region` remain |
| 2 | End of video on the new interface (autoplay off or no next video): a Replay button and up to six related videos over the player, replacing the bare paused frame; the autoplay countdown is unchanged | Done, phone 2 cards, desktop 6, Replay 44 px, replay restarts and closes it |
| 2 | First load of Home on a throttled phone (4x CPU, 1.6 Mbit/s, 150 ms RTT), production build: the 819 KB gz password word list and the Shaka player were in the first bundle; both load on demand now | FCP 16.4 s to 12.2 s, LCP 18.9 s to 14.5 s, TBT 1171 ms to 915 ms, JS transferred 2468 KB to 1651 KB; Watch LCP 12.8 s, CLS 0.002 |
| 2 | axe: every page has an h1 (visually hidden on list pages) | Done, phone Home and Watch 0 findings; desktop keeps `region` (9 to 15 nodes, moderate) |
| 2 | Offline shell: found that the service worker is built but never registered, so the installed app has no offline shell. A plain registration would precache 722 files (18.9 MiB) and the SvelteKit fallback page is not in that list | Not done in round 2; done in round 3 (below) |
| 3 | End screen scrim: the controls (seek bar, buttons, stats text) showed through the 0.93 black on a bright frame. Now 88 % black with an 18 px backdrop blur | Done, phone and 1440 px shots show no control ghosts, Replay 44 px on phone, 200 % text unchanged |
| 3 | Offline shell for the installed web app: custom worker `src/sw.ts` (shell page, entry chunks, settings and font precached; hashed chunks cache-first; thumbnails stale-while-revalidate, 300 max, CORS refetch; Invidious API reads network-first, 60 max, never `/auth/`; no video, ranges or manifests). skipWaiting and clients.claim: navigations go to the network first and assets are hashed, SvelteKit reloads on a missing old chunk. Browser builds, static and node (not Tizen, Electron, Capacitor); the node build keeps `/`, the client-only shell, with absolute asset paths. An Offline toast shows while offline | Done: Playwright offline mode, shell and a second route load with the network cut, recover when back, an updated worker activates with no waiting state (`scripts/webrOffline.mjs`). Install precaches 8 shell entries plus the chunks the first visit loaded (about 190 files) instead of 722 files |
| 3 | First load: the root layout imported the Tizen TV app (player, YouTube.js), so every browser loaded them. Now dynamic; YouTube.js is imported on the first session | Throttled phone, prod build, median of 3: Home FCP 12.3 s to 8.6 s, LCP 14.4 s to 10.7 s, JS 1651 to 1002 KB; Watch FCP 12.3 s to 8.6 s, LCP 12.7 s to 11.1 s, TBT 862 to 504 ms, JS 1670 to 1197 KB. Home, Library and Settings no longer fetch YouTube.js (raw JS on Home 5.2 MB to 3.0 MB) |
| 3 | Mini player: swipe sideways to close (40 % of its width or a flick; short swipe snaps back). Swipe down on the watch page docks it (already in; now covered by a script) | Done, touch events: dock, snap back at 70 px, dismiss at 210 px (`scripts/webrMini.mjs`) |
| 3 | Search results on a phone: the top bar keeps the query (back arrow and pill) as YouTube's app does. Filter row already 44 px, 0 controls under 44 px at 100 % and 200 % | Done, shots `/tmp/webr/s3/phone-search.png` |
| 3 | axe `region` on desktop: the sidebar is a labelled navigation landmark | Done, 0 findings on Home, Watch, Search and Library, phone and 1440 px |

## Night rounds, 2026-12-16 (night-r1 onward)

| Round | Item | State |
|---|---|---|
| 1 | Sign out other devices: the web toast and the TV line say how many devices ended ("6 other devices signed out", en and it), from the `{sessions}` the DELETE returns | Done, e2e reads the toast |
| 1 | `uploadsSeen` was persisted per profile but missing from `profilesNamespaceKeys`, so deleting a profile left it behind (no cross-profile leak: the store is namespaced). The key test now scans all of `src/lib`, not only `src/lib/stores` | Done |
| 1 | e2e: signed-out phone opens a TV link, registers or logs in through the real form, returns to `/link` through `pendingLink`, confirms and the TV signs in; also fixed the e2e for the grouped TV code and registration in the mocked config | Done, `npm run test:e2e:qrlink` 10/10 |
| 1 | First load: libsodium (about 1.1 MB raw with its inlined wasm) sat in the entry chunk because the sign-in, history and encryption modules import it statically. It loads on first use through `loadSodium()`; the 1.46 MB entry chunk is gone (largest remaining first-load chunks are the lazy Shaka and word list) | Done, build output compared, TV sim 760/760 |
| 2 | Subscriptions with no network: the first page of the feed is saved in the account's own local database (`feedSnapshots`, schema 6) and shown when the feed request fails, instead of an error page. Per profile, removed with the profile's database | Done, Playwright: 12 cards online, same 12 with the feed unreachable (`scripts/webrOfflineSubs.mjs`); unit test for the snapshot |
| 5 | Watch first load: the player stack (Shaka, YouTube.js, over 600 KB gzipped) competed with the watch page's own chunks, and the player area was 0 px high until it arrived, so the whole page jumped down. The player chunk now waits for the watch chrome (4 s cap), the chrome starts loading with the page, and the area keeps its 16:9 size meanwhile. The 49 one-icon Lucide chunks share one. The 1.4 MB Shaka chunk was never in `index.html`'s preload list (checked): it is fetched after the player data resolves | Throttled phone (4x CPU, 1.6 Mbit/s, 150 ms), prod build, median of 5, 9 s window, against origin/main: time to title 9.1 s to 7.6 s (service worker blocked), 8.4 s to 7.7 s (worker on); FCP 6.7 s to 6.4 s; CLS 0.259 to 0.002; requests 216 to 194. Time to first frame is flat (14.06 s to 13.95 s blocked, 9.2 s to 9.35 s with the worker): the player's own bytes set it. Earlier rounds' LCP figures were cut at 5 s, before the video frame, so they read the title; the video-frame LCP is 13.1 s on both. `scripts/webrPerf.mjs` gains `title`, `ttff`, the LCP element and layout shift sources (`--trace 1`); `scripts/webrGate.mjs` samples the player area while its chunk is pending |
| 5 | Desktop targets: header icons, sidebar rows, the sidebar toggle, the search field, card menus and comment actions were 32 to 40 px at 1440 px (YouTube's desktop toolbar is 40 px). The 44 px minimum now applies to every pointer; menu rows keep the stock height for a mouse. Channel row 40 to 44 px, comment author links 20 to 44 px (negative margin, layout unchanged), switch hit area 46 px, phone settings list rows 41 to 44 px | `scripts/webrTargets.mjs`: controls under 44 px at 1440 px, 7 pages, 26 to 56 per page before, 0 after |
| 5 | 200 % text sweep (Home, Watch, Search, Subscriptions, Library, Settings, Channel; phone with root font 200 %, desktop with the window halved as a 200 % default font does to rem media queries): the phone bottom bar ran past the window (Subscriptions cut, You off screen). It is now four equal columns with an ellipsis | 0 overflow, 0 clipped text, 0 boxes past the window on all 28 page and mode runs. Left: the 200 % root-font hack on a 1440 px window keeps 4 card columns (a harness artefact, real browsers shrink the media queries); text links inside a comment header and cards stay under 44 px only on the card's own stretched link |
| 6 | Subscriptions with no network, pull to refresh and the next page: the next page threw an uncaught "Failed to fetch" and moved the page counter on; a pull failed silently. Both keep the list (the saved first page included); a failure on a working connection toasts "Could not load this", offline the Offline notice is already up. The next page stops at a failure and asks again when the `online` event fires | Playwright, feed down: pull 12 cards, 0 errors; next page 12 cards, uncaught errors 1 to 0; back online 1 request (page 2). `scripts/webrOfflineSubs.mjs` |
| 6 | Channel Videos tab with no network: the first page (60 videos) and the header are saved per channel in `feedSnapshots` (twenty last opened channels, per profile, other snapshots untouched) and shown when the channel cannot be loaded; a channel never opened still shows the error page. The open-channel refresh, a tab or sort change and the next page no longer throw offline: the page stays as it was | Playwright: channel opened online, then offline: header and video back (0 before), errors 1 to 0. `scripts/webrOfflineChannel.mjs`; unit tests `test/channel-snapshot.test.ts` (5) |
| 7 | Watch time to first frame. Measured on the mocks over HTTP/2 (`scripts/webrPerf.mjs --h2 1`: the prod build served by node `http2` with a self-signed certificate, the way a real host does), service worker blocked, median of 5, throttled phone as above. Four changes. The app never draws Shaka's own controls, yet imported its UI build: web builds now alias to `shaka-player.compiled-es2021` (gzip 380 to 263 KB; the Tizen and Android TV builds keep the lowered `compiled`). YouTube.js (174 KB gzipped) was a static import of the player (SABR injection, the reload path) and rode along with every video; it now loads only for a video that carries a YouTube.js session (it is already loaded by then) or on the reload path. The player chunk waited for the page chrome (round 5's gate): the network is idle while the page's own chunks parse, so the gate is gone and `load()` starts the player import with the navigation (the chrome's import starts from the root layout, ahead of it). The component kit (bits-ui, svelte-toolbelt, runed, svelte-sonner, `newui/ui`) is one chunk | HTTP/2: first frame 13.2 s to 8.7 s, title 6.6 s to 6.1 s, FCP 5.5 s to 5.1 s, JS 1263 to 933 KB, requests 222 to 184 (run-to-run spread 0.2 s). HTTP/1.1 as in round 5: first frame 14.1 s to 9.5 s, title 7.6 s to 6.8 s. Player chunk closure 865 to 555 KB gzipped. Ruled out: a smaller Shaka than `compiled` (the `dash` build lacks HLS, which live streams use); preconnect (media goes through the backend proxy, the origin the API calls already opened); fetching the player data earlier (the YouTube.js page already asks the plain answer, `/player` and `/next` together, and the player import starts at the same time) |
| 7 | First-load waterfall on Home (HTTP/2). The new interface's chain was layout node, then Shell and ContentArea (a dynamic import of the layout's `$effect`), then the page, then NewHome: four hops of round trip and parse. `src/lib/newui/preload.ts` is called from the root layout's `load` and starts the shell and the route's page module at once (one table of route to modules); the network then carries the whole chain in one wave | Home FCP 5.3 s to 5.1 s, LCP 6.7 s to 6.2 s, requests 176 to 138, JS 635 to 619 KB. The wave count falls from four to two, but the first screen still needs 719 KB gzipped (a quarter of it in tiny shared modules), so on 1.6 Mbit the transfer, not the hops, sets FCP. A catch-all chunk for the shared `src/lib` code was tried and breaks the build (a merged module touches `window` while SvelteKit analyses the server build); dropped |
| 7 | Channel Shorts, Live and Playlists tabs with no network: the first page of each is saved per channel and tab (sixty last opened, per profile, in `feedSnapshots`, `channel-tab:<id>:<tab>`) and shown when the tab cannot load, as the Videos tab already is | Playwright: three tabs opened online, then the channel reopened with the network cut: 24 Shorts, 24 Live, 4 playlists back, selected tab kept, errors 0 (`scripts/webrOfflineChannel.mjs`); unit tests `test/channel-tab-snapshot.test.ts` (5). Found on the way: a reactive `$state` proxy cannot be stored by the database, so the raw response is saved |
| 8 | Watch page starts from the plain answer. The page waited for the backend's plain answer (0.66 s in production), the WEB `/player` and `/next` (about 9 s with a cold session) and built a `YT.VideoInfo` before rendering, so the player began only after the slowest. `getVideoPage(..., { progressive: true })` now returns as soon as the plain answer has usable streams, with the title, channel, thumbnails and length the answer carries (new optional `details` field), marked `detailsPending`; the player starts from the plain manifest and the page's own responses fill in the channel row, description, recommendations, storyboards and chapters (skeletons meanwhile, the player area never moves). Captions, the watch history entry (written with the real title), the DeArrow title, the media session metadata and ClosedCaptions' once-per-video reset all follow the details without resetting what the viewer did. SABR, live, walled and failure paths, the TV UI and Shorts (`getWatchDetails`) keep the full page first. The saved playback position is asked when the page loads, not when the player is ready. New marks: `plain-early`, `details-ready`, `first-segment-request`, `first-segment-response` | `scripts/watchProgressive.mjs` (dev servers, mocked YouTube, median of 5, service worker blocked, the page's own `/player` and `/next` 9 s after the request, plain answer 0.65 s, media one 350 ms round trip per request, caption token 7.6 s), main against this branch, ms from the page opening: time to title 11 961 to 2 913, first frame 12 635 to 3 411, page ready (details) 10 348 to 10 366 (unchanged: the details cost what they cost). With a quick YouTube (details 2.3 s, plain 0.56 s, media 250 ms): title 5 307 to 2 947, first frame 5 546 to 3 155. The same harness replays a SABR answer: page ready, token mint and player load are at the same times as on main. Production, signed in, unmodified r7 build, one live load (`yt.miro.micheledg.it`, jNQXAC9IVRw, a quick day): plain answer 0.56 s, `/player` 2.58 s, `/next` 2.90 s, first frame 4.49 s; the slow day in the round's brief had first frame 13.5 s, so the gain is the whole of `/player` and `/next` less what follows the plain answer (in the mock, first frame comes 2.1 s after the plain answer: player start, manifest, first segment). No live load of the new build was made: a dev server cannot be signed in, and unsigned the backend's lookups are walled from this address |
| 8 | Why `load()` takes 0.9 to 2.6 s after the player starts. From the marks: Shaka prepares the manifest locally (mock: 1.1 s in a dev build, before its first request), then fetches the first stream's index through the backend's proxy (one round trip; mock 0.36 s), and `load()` resolves 10 ms after that answer. The init and media segments follow and do not hold `load()`. So the slow day's 2.6 s is the proxy round trip to googlevideo (a cold TLS connection from the backend) plus local manifest work on a slow phone. Not changed: warming the backend's connection to googlevideo with an early range request, or serving the index bytes to Shaka from a prefetch, would cut the round trip but add requests to YouTube per watch and cannot be judged without live loads. Done: the playback position (an account's history is a backend round trip) is asked at page load, saving 0.15 to 0.3 s between the plain answer and `player-load` |
| 9 | The player's start and first request no longer wait behind the YouTube.js session. Cause, from one signed-in live load of production r8 with long-task and resource timings: two YouTube.js sessions were made at once (the details and the comments each called `getInnertube()`, so two `base.js` downloads of 2.8 MB), and each analyses the player script on the main thread on a cold cache (long tasks of 738 and 535 ms right after the downloads, ending where Shaka's first request fires). Shaka's manifest work, the Player mount and the history await all queue behind them; on a slower machine that is the 4.1 s between `plain-ready` and `player-load` and the 2.1 s between `player-load` and the first request. The caption token is not on the path: it is a plain `fetch` to the backend and `load()` never reads it (in the mock the token arrives 6 s after the first request with the same result; the 0.11 s coincidence is the same long task ending). Changes: `getInnertube()` shares the session being made, so it is made once; in a progressive page the session starts only after the player's first frame (or 3 s after `manifest-loaded`, or a failure, or a 15 s cap, `src/lib/player/detailsGate.ts`), and the comments wait behind the same gate; the captions no longer wait for the session (the client name is the constant WEB). New marks: `player-chunk-requested`, `player-chunk`, `player-mounted`, `shaka-attached`, `history-ready`, `details-start` | `scripts/watchProgressive.mjs --cpu 4` (page CPU 4x slower, plain 0.65 s, details 2.3 s, media 250 ms, cold session cache), main (r8) against this branch, ms: `plain-ready` 4 768 to 2 099, `player-load` 5 489 to 2 726, first request 6 706 to 4 112, first frame 8 274 to 4 813, title 7 556 to 4 839; page ready (description, recommendations) 7 344 to 10 356, because the session now starts after the first frame. At normal CPU the gain is small: first frame 3 110 to 2 885 (quick YouTube), 3 332 to 3 462 (slow, noise), details 3 659 to 6 087 and 10 459 to 13 331. The live load itself (fast, signed in) was already 0.3 s from `plain-ready` to `player-load`; the stall appears when the machine or the session is slow. Captions: still drawn on a plain video (the mock caption cue is on screen and the `timedtext` request is made, token before and after the details). `video.textTracks` is empty by design: the player draws captions itself (`ClosedCaptions.svelte`, its own renderer over the video), it never adds Shaka text tracks |

## PWA

| # | Gap | Impact | Effort | Blocked by |
|---|---|---|---|---|
| 1 | Offline viewing: downloads are files saved by the browser, not an in-app library that plays offline. | Medium | L | No |
| 2 | Background playback on a phone (screen off) depends on the browser; Media Session metadata and position are set, but iOS Safari still pauses. | Medium | n/a | Yes, browser policy |
| 3 | Share target (receive a YouTube link and open it in the app). Present: `/share` handles the system share sheet. | none | done | No |
| 4 | Web push (see web 6). | Medium | L | No |

## TV (Tizen, Samsung)

| # | Gap | Impact | Effort | Blocked by |
|---|---|---|---|---|
| 1 | Search typing: 22 to 23 key presses for four letters on the on-screen keyboard. No voice input. | High | M for a faster keyboard, n/a for voice | Voice: believed blocked, a web app on Tizen has no access to the remote's microphone; not confirmed |
| 2 | Everything below is built and simulator-tested only; none of it has run on the real TV (list at the end). | High | S (a session with the TV) | Needs the owner's TV |
| 3 | Channel Home and Community tabs, live chat, comments posting: same as the web, plus no keyboard-friendly way to write. | Low | L | Yes |
| 4 | Digest shelves can still crowd the top on a profile with many prolific channels; capped at two, order For you, Shorts, Continue, digests. Real feel unknown. | Medium | S to tune | No |
| 5 | Quality: Auto reads "Auto (1080p)" from adaptation events; a manual 4K option is capped by the screen restriction to 1080p. | Low | S | No (panel limit) |
| 6 | Comments and description open as panels; no "show replies" depth beyond one level. Not audited. | Low | M | No |

## TV items that need the real TV

Install the staged package first (`C:\Users\miche\wgt-stage-tv\Materialious.wgt`, built from the
latest `tv-live-*` branch with `scripts/package-tizen.sh`'s steps, signed with the `michele`
profile; do not install without the owner's say). Then, in this order, with what to look for:

1. **Quality and ABR.** Open any 1080p video; the pill must read "Auto (1080p)" within a few
   seconds and the picture must be sharp. Before the fix it stayed at a low rung. Switch to a manual
   rung and back to Auto.
2. **Single spinner.** From a cold start of a video, exactly one spinner shows, over the poster,
   until playback starts; seek and buffer once and confirm there is never a second ring.
3. **Home order and first focus.** Home opens on the first For you card (not a chip). Rows, top to
   bottom: For you, Shorts (unless hidden by setting), Continue watching, at most two digest
   shelves, the rest, Trending.
4. **Shorts.** Row 2 is reachable with one Down; a Short opens the vertical player; Down plays the
   next one; Back returns to the card it came from.
5. **Topic chips.** The strip sits at the bottom of the hero (All plus up to five topics). Up from
   the first card reaches it; picking a topic shows Continue plus one row for that topic; All
   restores the shelves. Check the strip fits at the TV's real font scale.
6. **Digest cap.** With the real subscription list, count digest shelves (must be 2 or fewer) and
   check no channel fills the first screen.
7. **Like.** More menu, last row: "Mi piace" saves with a toast; the video appears in Library, Liked
   videos, and in the web and native app's "Liked videos" list; "Rimuovi Mi piace" undoes it.
   Leave the list as found.
8. **Bell.** On a subscribed channel the bell button cycles Personalizzate, Tutte, Nessuna; set it
   back to the level it had.
9. **Press budgets.** Re-walk the task list (docs/TV-PARITY.md) with the real remote: Shorts within
   3 presses, profile switch within 7, search within 31.
10. **Storyboard preview on seek**, **Why this video** menu and **history seed** (Home reflects the
    Takeout import) on real data.
11. **Performance.** Hold Right on a 40-card row: no dropped focus or flicker (Chromium 69 on the
    TV's CPU is the limit, not the simulator's).

### Results of the live session (round 13, 2026-12-14)

| # | Item | Result |
|---|------|--------|
| 1 | Quality and ABR | Fixed and passed: Auto floors at 720p on TV, no 240p drop over 2 minutes |
| 2 | Single spinner | Pass: one ring at most |
| 3 | Home order, first focus | Pass: For you, Continue, two digests, rest (Shorts hidden by setting) |
| 4 | Shorts | Not testable: the instance's Shorts endpoint returns parse errors |
| 5 | Topic chips | Pass |
| 6 | Digest cap | Pass: two shelves |
| 7 | Like | Pass; undo not run (load budget), one Liked entry left behind |
| 8 | Bell | Pass, restored |
| 9 | Press budgets | Not re-walked live; simulator budgets unchanged |
| 10 | Seek preview, Why this video, history seed | Pass; Home shows digests and topics built from the profile |
| 11 | Performance | About 8 fps while a key repeats; no drops |

### Remaining after web-r7, ranked

1. Install the build on the real host and run the offline check live (installed app on the owner's
   phone: airplane mode, then back); `scripts/webrOffline.mjs` only proves it on mocks.
2. Home and Watch still need 0.6 to 0.7 MB gzipped before the first screen (Svelte runtime 31 KB,
   the store and API chunk 79 KB, the layout 54 KB, beercss 35 KB and the shell stylesheet 22 KB).
   Cutting it takes a smaller layout: split the stores and API client per route, drop beercss from
   the new interface's path (it is only for the classic one), load non-active locales on demand.
3. Watch first frame is now 8.7 s on the throttled phone: 4.8 s before the watch route's `load`
   runs (entry chunks and boot), 3.9 s from there to the first frame (the player's 300 KB Shaka
   among it). The player could shrink further only with a custom Shaka build (DASH, HLS and the
   transmuxer, no text or cast).
4. Offline feed: authenticated endpoints are deliberately not cached; Subscriptions and channels
   work offline from the snapshots, Home and Search do not.
5. Desktop touch targets: toolbar controls are 32 to 36 px at 1440 px (mouse); fine on phone.
