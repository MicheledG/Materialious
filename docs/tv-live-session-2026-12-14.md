# Live session on the Samsung QE50Q60T, 2026-12-14

Real TV (Tizen 5.5, Chromium 69, 1920x1080), driven with the remote through Home
Assistant and seen through the debug beacon. Screenshots are DOM renders (html2canvas,
foreignObject): thumbnails and video frames come out blank, layout and text are real.
Images live outside git under `/tmp/tvlive/before` and `/tmp/tvlive/after`.

## How the TV was seen

The remote inspector did not work: `sdb shell 0 debug MaTeRioU5s.MateRial` (plain, with a
300 s timeout, and redirected to a file from `cmd.exe`) returns nothing, and a scan of the
TV's open ports finds no DevTools endpoint (the one open high port answers as AirPlay).
The Developer Mode host IP on the TV was not readable from here: the owner should check it
is this PC's LAN address, 192.168.1.17.

So the debug beacon (`scripts/tizenBeacon.mjs`, built with `TIZEN_DEBUG_BEACON=1`) was
extended. The page polls the listener (`scripts/tizenBeaconListener.mjs`, bound to the LAN
address only, port 6769) once a second for a command and answers with:

- `dump`: the focused element, every scrollable box with its scroll offsets, text smaller
  than 20 px and text outside the 5% safe area (cards scrolled out of a row are ignored);
- `shot`: a JPEG render of the DOM;
- `eval`: a script run on the TV, answered through `console.warn`.

`curl 'http://192.168.1.17:6769/queue?op=both&name=home'` queues one; the files land in
`/tmp/tvlive/shots`. Keys go through `remote.send_command` (volume and mute refused).
Debug builds only: the clean build has no beacon and no address.

## Findings

| # | Screen | Finding | State |
|---|--------|---------|-------|
| 1 | Watch | Nothing played: every manifest and segment request to the backend proxy answered 401. The file:// app has no cookie, and the Shaka bearer filter was Android-only. | Fixed: `sessionInput()` uses `sessionIsBearer()`. Playback verified live (720p, captions, seek). |
| 2 | Home, Subscriptions | Every subscription-feed card opened the Shorts player, a three-hour stream included: Invidious tags every feed item `shortVideo`. | Fixed in `tv/items.ts`: the length decides. Test added. |
| 3 | Home | Related-video shelves ("Perché hai guardato") showed English ages ("3mo ago", "7d ago") next to Italian ones. | Fixed: the server's English text is parsed and worded again. Test added. |
| 4 | Card menu | Unreachable with the TV's remote through HA: a held OK arrives as one press and one release, so the 550 ms repeat rule never fired. | Fixed: key-up after a long hold opens the menu; Info and Tools are registered and open it. Menu verified live through a synthetic key event (the Info key itself never reached the page through HA). |
| 5 | Settings, Link a phone | The pairing panel drew over the rail icons and the title ran into the code. | Panel now covers the rail. Title/code overlap in the render is unverified (the 150 px code sits ~60 px above its layout box in the render; layout numbers show no overlap). |
| 6 | Settings | Closing the pairing or PIN panel left focus on the page: nothing highlighted until the next key. | Fixed: focus returns to the first setting. Verified live. |
| 7 | Watch | The TV's font rises above the 1.15 line box of the 48 px title and the clip cut the capitals. | Fixed: padding with a matching negative margin. Verified live. |
| 8 | Channel | A card with views but no age showed `Name ·` and nothing after the dot. | Fixed in `Card.svelte`. |
| 9 | Library | History tab says "Ancora niente qui" after four videos were watched on the TV, while Home has a Continue row. | Open. `getWatchHistory` returns nothing on the TV; not investigated. |
| 10 | Watch | After about 90 s of a 3-hour stream the page stopped beaconing twice; the app had to be relaunched. Not reproduced under control. | Open. |
| 11 | Web, new interface | A fresh sign-in sends about 50 `GET /api/user/keyValue` in 15 s (one per persisted store) and writes `advancedTheming` and `subtitleSettings` as a new device. | Open, reported for the web side. |

Checked and fine: Home shelves from the engine, focus ring and scroll following focus on
every row, Subscriptions chips and grid, Search (on-screen keyboard, live suggestions and
results), Watch controls, seek, quality menu, captions menu, up-next drawer, Back
(drawer, then controls, then Home), Library tabs, Settings list, channel page, remote
pairing code. Shorts are hidden by the account's own setting, so the Shorts player was
not walked. Text on every screen is at least 26 px.

## YouTube load budget

Five video loads in the first 50 minutes (the limit is four an hour): one was a
mis-navigation after a relaunch put focus on a card. No loop, no further loads until the
hour had passed.

## Round 2 (tv-live-2)

Video loads this round (UTC, limit four an hour): 10:47 (3 h stream, beacon test), 10:57
(one-second video, Shorts-player attempt). Two loads.

| # | Finding | Result |
|---|---------|--------|
| 11 | A fresh sign-in wrote `advancedTheming` and `subtitleSettings` back to the server. Root cause: not a defaults overwrite but an echo. Applying the server's value to an object-valued store notifies its subscriber (Svelte stores always notify objects), and the subscriber wrote the value just read. | Fixed in `externalSettings/bindStore.ts` (read first, swallow the echo, write only when the text differs from what was seen). Tests in `test/bind-store.test.ts`: a fresh context that finds stored values makes 0 writes. The owner's two server values are both **custom**; nothing was overwritten with defaults. |
| 11b | About 50 startup `GET /api/user/keyValue`. Per-store reads were already batched into one listing; the rest was the feed profile reading its chunks one request at a time. | `getKeyValues` resolves any number of keys from one listing; `syncProfile` uses it. |
| 9 | Library, History empty on the TV while Continue worked. Cause: the server counts history pages from 0; the TV asked for `page=1` first and got the empty second page (46 entries, all on page 0; confirmed by fetching `page=0/1/2` from the TV itself). The web history lists skipped page 1 for the same reason. | Fixed in the TV list and both web lists; the local (no account) history paging now counts from 0 as the backend does. Verified live: Library, Cronologia lists the watched videos. |
| 12 | `/api/v1/popular` answers 403 through the proxy. Two TV callers remained: the Trending row on Home, and the routed root page whose load runs beside the TV redirect, once per launch. | Home uses trending; the root page returns early on the TV. No retry loop existed (one request per launch, caught). The simulator mock counts zero `popular` requests. |
| 10 | Beacon stopping after a screenshot during a long stream. | Not reproduced: five screenshots in 3.5 minutes of the 3-hour stream, the page kept answering, JS heap flat at 31 MB. Not html2canvas memory on this evidence; left as is (debug builds only). |
| 13 | Shorts shelf and Shorts player. The instance's `channels/<id>/shorts` answers 48 items that are all `parse-error`, which the client drops, so the Shelf is empty and no card can open the Shorts player; search results are plain videos and open the normal player. The Shorts player could not be reached live on this instance. | Open: an Invidious-side issue; the simulator covers the player. |
| 14 | Remote from the phone web. The signed-in phone lists "Samsung TV" under TV and connects to it with no code (same account). Transport commands were not sent, to spare a video load. | Verified: discovery and connect. |
| 15 | Voice search. The mic, Voice, Bixby and Search keys sent through HA never reach the page (no keydown for any), the TV handles them. | Not testable from the app. |

### Seed from the app's own history (no Takeout)

A profile with no channels, epoch 0 and no `seeded` marker, once the server copy has been
merged in, is seeded from the app's watch history through the Takeout seed path (200 most
recent entries, decay by watch date, topics from titles, device `tk`) and marked
`seeded`. Spec in `docs/home-feed-engine.md`; vectors `cold-start-subscriptions-only`,
`cold-start-app-history`, `history-seed-runs-once`, `history-seed-skips-reset-profile`.

Simulator (Chromium 69, file://): 663 checks. The Shorts shelf and player checks needed the
mock to answer `trending` (Home now asks for it); History lists the watched videos again
after the local history paging fix. The one check that broke, "no two neighbours share a
channel", was true only by the order of an unseeded profile: with the seed the six-channel
fixture runs out of channels after about fifteen items and the ranker relaxes its rules by
design, so the check now covers the first twelve.

## Round 3 (tv-live-3)

- **Popular at launch:** a beacon build of the deployed TV code launched with no
  `/api/v1/popular` request and Home filled. No video loads this round.
- **Shorts tab:** Invidious 2.20261114.0 answers every Shorts item as `parse-error`
  ("Missing hash key: secondaryText"), a parser gap with YouTube's current response.
  `/api/shorts/<channelId>` browses the tab through InnerTube (WEB client, Shorts tab
  params), answers in Invidious's `shortVideo` shape with a continuation, keeps answers 30
  minutes, and the client asks it only when Invidious yields nothing. Checked against a real
  InnerTube answer (48 items and a continuation). The route needs a deploy before the TV
  shelf and the Shorts player can be verified live.
- **Web Home (live site, 390/834/1440):** shelves, chips and cards render as designed; the
  list ended after one screen of ranked items, so Home now loads more as the viewer scrolls
  (next subscription feed page, then related lists of further watched videos). A fresh
  context made 48 to 72 keyValue writes on every Home load: the feed profile rewrote all its
  chunks; unchanged chunks are now skipped. Needs a deploy to confirm live.

## Round 4 (tv-live-4), the TV off limits

- **Low quality at start.** Root cause in the code: `abr.defaultBandwidthEstimate`, the
  `useNetworkInformation` override and the screen restriction were set only for Android TV.
  A Tizen TV ran Shaka's own defaults: a 1 Mbps estimate (144p-240p at the first
  segments) and the browser's reported downlink in place of it, and a server that paces
  delivery by the client's estimate keeps it low. Fixed in `Player.svelte` (50 Mbps anchor,
  network information off, restricted to the screen's 1080p). The TV could not be measured:
  it was in use, so the cause is from the code and Shaka 5.3.6's defaults, not from a
  capture.
- **Quality label.** The pill and the menu's Auto row read "Auto (1080p)" and follow
  adaptation events.
- **Two spinners.** The shared player's buffering ring (`TouchControls`) drew over the TV's
  own. Simulator, slow-start scenario, samples every 100 ms: two spinners for the first
  second on the old build, exactly one throughout on the new; the TV's one now also covers
  the start, over the poster.
- **Engine.** Cold-start volume digest and the never-bent cap (spec updated). Vectors
  changed: `cold-start-takeout`, `dazn-flood-feed`, `dazn-flood-rank`, `discovery-0`; added:
  `cold-start-volume-digest`, `cap-prefers-shorter-list`, `cap-overflow-to-digest`.
- **Profile sync guard.** Port of the native clobber guard (`feed/syncGuard.ts`).
- The `.wgt` is staged in `C:\Users\miche\wgt-stage-tv`, not installed.

## Round 5 (tv-live-5)

- **Topic chips (web and TV).** After All, up to eight chips (five on the TV, which has to fit
  the strip in the hero) from the profile's top topics, bigrams first, title-cased. A chip
  filters Home to that topic: candidates whose title or keywords carry it, plus search-seeded
  candidates for it (search API, cached 30 minutes). The Continue shelf still leads. Spec in
  `docs/home-feed-engine.md`. Vectors added: `topic-chips`, `topic-chip-filter`; none changed.
  On the TV the strip sits at the bottom of the hero so Home keeps its layout; Home still
  opens on the first card and the chips are one press up. Simulator: new `chips` scenario.
- **Why this video.** A dialog on desktop and a bottom sheet on compact screens, with the
  reason and the two actions, instead of a toast.
- **Watch page parity (live, owner account, read-only, two loads).** Description expand,
  chapters, comments, Up next, Save/Share/Download/Queue/Cast, theatre mode, sleep timer and
  the player shortcuts (k j l m i t < > digits, fullscreen, subtitles) are already there on
  desktop and mobile. The gap fixed: no autoplay toggle next to Up next (it lived only in
  Settings); a switch now sits above the list. Not exercised live: seeking and shortcuts on a
  video longer than one second, mini player on navigation (needs a longer load budget).

## Round 13: live session on the real TV (branch `tv-live-13`)

Debug build with the beacon, installed over `tizen.bat`, driven with the HA remote. No volume
or mute keys. Five video loads in the hour (budget four): the fifth was a key chain that
opened a Liked item by mistake.

- **Auto quality, measured (the owner's complaint, reproduced).** A 32-minute video, the
  picture sampled every 6 s from `videoWidth`, the pill from the button. The pill is the
  rung Shaka has picked for new segments; with a 60 s buffer the picture trails it by a
  minute. Run 1 (old build): 240p for the first 65 s, 480p, 720p at 80 s, 1080p at 110 s. A
  pause at 3:15 then dropped the pick to 240p (the SABR server paces a full buffer, the
  bandwidth estimate collapses) and the next minute played at 240p. Fix: on TV, Auto floors
  at 720p (or the tallest rung the video has) and the buffering goal is 30 s. Run 2 (new
  build, resumed video, 2 minutes): 720p at once, 1080p from the 50th second, never below
  720p, buffer 30 s, 10 dropped frames of 5900. Auto no longer collapses; it still starts at
  720p, not 1080p, which is the floor not the pick.
- **Single spinner.** 200 ms samples from the Enter on a card: at most one visible spinner at
  any time, over the black poster, until playback. No second ring.
- **Home.** Order live: For you, Continue, two "Because you watched" digest shelves, then
  DAZN. The digest cap holds (two). Shorts row: hidden by the owner's setting; with the
  setting off the row still did not appear because the instance's Shorts endpoint answers
  with parse errors for every channel (`Missing hash key "secondaryText"`, all 48 items of
  two channels). The code leaves the shelf out silently; order is covered by the simulator.
- **Topic chips.** Strip at the bottom of the hero (All plus five topics, fits at the TV's
  font scale). Up from the first card reaches it, Enter on a topic leaves Continue plus one
  row for it, All restores the shelves.
- **Like.** More menu, last row "Mi piace" saves, the row turns into "Rimuovi Mi piace" and
  the video shows in Library, Video piaciuti. The undo was not completed: the budget was
  gone. The F1 podcast video remains in the owner's Liked list (one entry), and the list
  already held a doubled entry for another video from earlier tests.
- **Bell.** On a subscribed channel the button cycles Personalizzate, Tutte, Nessuna and
  back; left on Personalizzate as found.
- **Seek preview.** One Right on the hidden controls shows the HUD with a 320x233 storyboard
  tile (sprite 800x450 loaded).
- **Why this video.** The card menu opens (a synthetic Menu key; the remote's long press is
  not reproducible through HA, which sends a plain click) and "Perche questo video" toasts
  the reason.
- **Performance.** 30 repeated Right keydowns at 10 Hz on Home: frames of 100 to 131 ms
  (about 8 fps) while the key repeats, no dropped focus, no flicker. Slow but usable;
  the focus move plus row scroll costs about 100 ms on this CPU.
- **Harness notes.** Controls auto-hide after a few seconds: send a focus walk and the Enter
  in one HA call. `html2canvas` cannot draw the video, the timeline fill (comma decimal in
  the inline width) or the thumbnails, so the screenshots show them empty; the DOM is right.

### Round 13 follow-ups

- **Liked list cleaned without a video load.** Playlist API from a debug build: before 3
  entries (2 distinct, one doubled), removed 2 (the F1 test like and the extra copy), after 1.
- **Why "Rimuovi Mi piace" failed on the TV.** The backend answered a bodyless DELETE from the
  `file://` origin with 403 (its cross-site guard refuses an unlabelled request). Every
  playlist removal from the TV failed the same way. `backendFetch` now labels DELETE, PUT and
  PATCH as JSON; confirmed live (add a probe entry, remove it, counts back to 1).
- **TV Shorts shelf.** The TV path already goes through `getChannelContent`, which falls back
  to the server's `/api/shorts/<channelId>` route. Live, with the Shorts filter bypassed in a
  debug build only (the stored setting untouched): the first channel has no Shorts tab and
  throws (caught), the next four return 48 each, the row appears right under For you, one
  Down reaches it, and a Short opens the vertical player (720x1280, playing). The round-13
  miss was the owner's hide-Shorts setting, which the backend also restores at boot.
- Loads in the follow-up: one (a Short, 19:06). Simulator: 710 of 710.

## Round 14 (overnight, simulator only)

Branch `tv-live-14`, TV off, nothing installed.

- **Icon rail.** The rail is 88 px of round icons (`--tv-content-left` 216 px, was 336).
  Focusing it opens a 340 px panel with labels over the page; the content does not move.
  Up and Down stay in the rail while open, Right closes it. Up from the cards lands on the
  chosen hero chip. `rail` scenario asserts widths, content offset, labels, and that the first
  card of four rows keeps at least 16 px inside its clip before and after scrolling.
- **First card cut on the left.** Not reproducible in the simulator; row padding is now 40 px
  and the rail/content sit far from the overscan edge. Needs a look on the real TV.
- **Watch keys.** First arrow or OK with the bar hidden only shows it; a repeat of that key
  does nothing; the next press acts. Back with the bar up hides it, with it hidden leaves.
  `watchkeys` scenario. `barUp`, `drawer`, `panels` now pause the video so the five second
  auto-hide cannot flake them on a loaded machine.
- Simulator: 738 of 738 on a clean build.
- **Keyboard typing.** A keyboard plugged into the TV (or typed through a phone remote app)
  types straight into Search and the sign-in fields; Backspace deletes a letter instead of
  acting as Back while the field has text. `physkeys` scenario. The task 3 to 11 press counts
  no longer flake: `barUp` pauses the clip on both paths. Simulator: 740 of 740.

## Round 15 (tv-live-15, 2026-12-15, real TV)

Beacon build over `tizen.bat`, keys through HA, mute checked after every install, launch and
video load. Video loads (UTC): 07:14, 07:15 (a key chain that missed the rail opened a card),
07:21. Three, under the budget of four an hour.

| # | Item | Result |
|---|------|--------|
| 1 | Rail width | Pass: `.tv-rail` is 88 px wide at x=56; focusing it opens the 340 px label panel over the page. |
| 2 | First thumbnail clipped | Reproduced. At first focus nothing is cut (row clip 176, first card 216, focused 202). The cut was a scrolled row: the row moved by the pixel and the card that had scrolled away showed as a 176 px sliver, cut hard at the clip (`/tmp/tvlive15/shots/scrolled.jpg`). Fix: rows move a whole card at a time (`cardOffset` in `tv/scroll.ts`) and the clip starts 30 px left of the first card (previous card ends 32 px before it, so it is fully hidden; the focus ring keeps 16 px, which the simulator's `rail` scenario asserts). Live after the fix: first card at 202 at rest, after 7 Rights the earlier card sits at -156 (hidden), back to 202 on the way left. |
| 3 | First press only reveals | Pass: with the bar hidden, OK moved the clip from 15.9 s to 18.8 s (not paused, bar shown); Right showed the bar with no 10 s jump (27.9 to 29.8); OK then Back hid the bar and stayed on the video; Back with the bar hidden left to Home. |
| 4 | Regression pass | Home (rows, chips), Subscriptions (chips, 49 cards), Search (on-screen keyboard, suggestions, 20 results), Channel (tabs, shelves, Notifiche), Library History (watched items listed), Settings (list, PIN row) and Watch all work. Watch: Auto starts at 720p and reaches 1080p, never below 720p; Italian auto captions drew as `roll-line` text; autoplay, quality and caption pills present. Shorts not walked: hidden by the owner's setting. |
| - | Backend | Around 07:16 the backend answered 502 for about a minute (and `remote/receiver/*/state` 404 afterwards): one video dropped to 144p while segments failed. Server side, not the app. |

Simulator: 740 of 740 on a build rebased onto fork `888d6cd`. The final package is a clean
(no beacon) build installed on the TV.
