# TV parity: the Tizen interface against YouTube on Samsung TV

The Tizen interface (`materialious/src/lib/tv/`) is measured here against the
YouTube TV (leanback) app on a Samsung set. Each row names the state in this
fork (done, partial, missing) and the simulator scenario that proves it.

The scenarios run `materialious/scripts/tizenSim.mjs` (Chromium 69, 1920 x 1080,
Italian UI, mocks only, no request leaves the machine). Every screen step asserts
that the focused element is whole inside the screen and its frame, that no two text
boxes overlap, and that no English string shows under `it-IT`. Rows marked
`tvShots` are shown by `scripts/tvShots.mjs` (needs a signed-out or
multi-profile state the simulator does not seed).

The simulator needs two fixtures it does not make itself: `/tmp/tv-parity/media/clip.webm`
(any short VP9 clip) and the DASH set `/tmp/tv-parity/media/dash/manifest.mpd` (ffmpeg
`-f dash -single_file 1 -dash_segment_type webm` of a `testsrc2` plus `sine` input).
Without the DASH set the player logs "Failed to get player id" and "Unable to make
request to Companion", the clip never plays, and the storyboard preview, the
subscribe toggle and the Shorts checks fail with it.

```sh
cd materialious
npm run build:tizen
node scripts/tizenSim.mjs --out /tmp/tv-sim            # every scenario
node scripts/tizenSim.mjs --only panels,tabs           # some of them
node scripts/tvShots.mjs --file build-tizen/index.html --out /tmp/tv-shots
```

| Feature | State | What is there / what is not | Scenario |
|---|---|---|---|
| Profiles and account switch | done | Profile panel on the rail, switch, PIN lock, add account | `profiles`; `tvShots` 08-switcher |
| Sign-in | done | Quick Connect code (no typing) and password with the on-screen keyboard | `tvShots` 50-signin-code, 51-signin-password |
| Home: rows | done | New from subscriptions, Continue watching, Trending; rows hold 1080p | `home` |
| Home: hero | done | Follows focus once it rests; leaves when a lower row is focused | `home` |
| Home: card meta | done | Channel, views, age; the views drop before the age when it does not fit | `home` (age on every card) |
| Subscriptions: channel strip | done | Round channel chips, "All subscriptions" at the end | `subscriptions` |
| Subscriptions: latest videos | done | Feed grid under the strip | `subscriptions` |
| Library: History | done | Grid with resume bars, long-press removes an entry | `library`, `cardmenu` |
| Library: Playlists | done | Personal playlists, open one, Play all | `library` |
| Library: Watch later, Liked | done | Tabs of their own after History; the list is found by YouTube's id (`WL`, `LL`) or by its title in English or Italian; no such list says "Nothing here yet" | `library` |
| Search: on-screen keyboard | done | Voice-less keyboard, Search key | `search` |
| Search: suggestions | done | Suggestions while typing | `search` |
| Search: history | done | Recent searches on an empty box | `search` |
| Search: empty and error | done | "No results", "Could not load this" | `states` |
| Search: voice | missing | The remote's microphone is not wired in | |
| Channel: Videos | done | Grid with continuation | `tabs` |
| Channel: Shorts | done | Vertical thumbnails, five a row | `tabs` |
| Channel: Live | done | Streams grid | `tabs` |
| Channel: Playlists | done | Channel playlists | `tabs` |
| Channel: Home | done | Landing tab: shelves of latest videos, Shorts, streams and playlists (ten cards each, vertical for Shorts); Down walks the shelves | `shelves` |
| Channel: subscribe | done | Subscribe / Subscribed button | `tabs` |
| Watch: controls | done | Play, seek 10 s, previous / next; the pills sit by use: chapters, speed and quality left of the buttons, captions, More and autoplay right | `watch`, `tasks` |
| Watch: seek with storyboard thumbnails | done | Preview above the bar and in the seek HUD | `panels` |
| Watch: chapters | done | Ticks on the bar, chapter name, chapter menu | `watch`, `panels` |
| Watch: captions menu | done | Track list, off, on | `watch` |
| Watch: caption position | done | Captions rise above the single control block while the controls are open | `panels`, `drawer` |
| Watch: controls leave the video visible | done | Title top-left, bar and one button row over top and bottom scrims; at least 55% of the video stays uncovered | `drawer` |
| Watch: up-next drawer | done | Collapsed to a heading at the bottom edge; Down from the buttons pulls it up over a dimmed video, Up or Back puts it away | `drawer` |
| Watch: quality, speed | done | Menus on the bar | `watch` |
| Watch: like / dislike | missing | The fork's API has no rating call (web neither); the count shows in the description panel | |
| Watch: subscribe | done | In the More menu on the button row; state read from the account | `panels` |
| Watch: save to playlist | done | More menu: Watch later in one press (first row), or the list of personal playlists; confirms with a toast | `panels`, `tasks` |
| Watch: autoplay | done | Toggle on the bar | `watch` |
| Watch: up next | done | Drawer of the playlist or recommendations | `watch`, `drawer` |
| Watch: end-screen countdown | done | Next video card, 5 s, OK plays, Back cancels | `watch` |
| Watch: description panel | done | Views, likes, age; lines scroll; a timestamp line seeks | `panels` |
| Watch: comments | partial | Top or newest first (the row above the first comment), replies of a comment (OK opens them, Back returns to the comment); no posting | `comments`, `panels` |
| Shorts | partial | A Shorts shelf on Home (latest clips of the first five subscriptions, hidden by the Hide Shorts setting) and the channel Shorts tab open a vertical player; Up / Down move between clips, Back leaves; no feed-style autoplay of unrelated clips | `homeshorts`, `tabs` |
| Settings | partial | Autoplay, speed, quality, captions rules, PIN, sign out; no caption style editor | `settings` |
| Link with phone / remote pairing | done | First row of Settings: the code, its countdown, linked accounts; focus lands on the panel. The phone's cast arrives with a "Playing from <phone>" toast (`docs/REMOTE-AND-CAST.md`) | `tasks` (8), `e2e/remote.e2e.mjs` |
| Left into the rail | done | Left from a screen enters the rail at that screen's own entry, so Search is Left, Up and the profile Left, Up, Up | `tasks` (2, 10) |
| Icon rail | done | 88 px icon rail at 1920; focusing it opens labels over the page without moving the content; Right closes it; first card of every row stays whole | `rail`, `home` |
| Watch: the bar at the start | done | The bar greets a starting video with focus on Play; before this round arrows and OK did nothing until it hid (five seconds); now arrows seek and OK pauses | `tasks`, `watch` |
| Back behaviour | done | Menu, then controls, then screen; Home asks twice before exit; a short leaves at once | `tabs`, `panels`, `cardmenu`, `watch` |
| Focus memory: per row | done | Up / Down return to the card a row was left from | `memory`, `subscriptions` |
| Focus memory: per screen | done | Right from the rail and Back from a screen return to the card left | `memory`, `subscriptions` |
| Loading skeletons | done | Home hero and rows, page grids, the channel strip | `memory` |
| Error and empty states | done | One status component with Retry | `states` |
| Long press / menu key | done | Hold OK or press the menu key: Play, Play next, Add to queue, Watch later, Add to playlist, Open channel, Remove from history | `cardmenu` |
| Long press: other actions | partial | Play next, Add to queue and Watch later (one press) are there; Not interested and Share to phone are not (the relay carries phone to TV only) | `cardmenu` |

Counts: 49 rows, 43 done, 4 partial, 2 missing (kept in step with the table by hand).

## Round 2: remote-only walkthroughs against YouTube TV

Method. The `tasks` scenario of `scripts/tizenSim.mjs` does eleven everyday jobs with nothing
but arrow, OK and Back presses, in Chromium 69 at 1920 x 1080 under it-IT, and counts them.
`walkTo` moves focus the way a viewer would, one arrow at a time toward the target and
trying the other axis when a press moved nothing; a press that moved nothing still counts.
A watch task starts on a video that has played for a few seconds with the bar hidden, so
every one pays the press that brings the bar up. Task 2 types "tech" on the keyboard. Each
task also asserts its outcome and a budget, so a regression in presses fails the scenario.

"YouTube TV" is the count from that app's known layout (a Samsung set, leanback), not a
measurement on a set. "Before" is this fork at `df67c35c`: tasks 1, 2, 4 to 8, 10 and 11
were measured on that build; task 3 and the watch tasks with chapters are derived from its
button order (the simulator's mock had no chapters until now), and say so.

| # | Task | YouTube TV | Before | After | What changed |
|---|---|---|---|---|---|
| 1 | Play the newest subscription video | 5 | 1 | 1 | Home opens on that row, focus on its first card |
| 2 | Search by keyboard, open a channel ("tech") | 3 + typing + 2 | 70 (a) | 29 | Left enters the rail at Home, so Search is Left, Up, OK; the results follow the typing, so the Search key is not needed; Right leaves the keyboard for them |
| 3 | Jump to a chapter | 4 | 6 (derived) | 6 | Chapters keep the pill nearest the buttons |
| 4 | Italian captions | 6 | 9 (derived) | 7 | Captions are three presses right of Play, not five left |
| 5 | Speed 1.5x | 6 | 9 (derived) | 8 | Speed moved from four presses to three |
| 6w | Save to Watch later | 4 | 9 (via the playlist list) | 7 | First row of More |
| 6 | Add to a named playlist | 5 | 9 | 9 | no change |
| 7 | Resume from history | 5 | 2 | 2 | Continue watching row on Home; the player resumes by itself |
| 8 | Show the Link with phone code | 5 | 6 | 6 | Link is now the first row of Settings, and Left lands on Home: a wash |
| 9 | Receive a cast from the phone | 0 | 0 | 0 | the TV opens the video itself; the toast now names the phone |
| 10 | Open the profile panel (switch) | 4 | 7 | 5 (b) | Left, Up, Up, OK |
| 11 | A Short | 4 | 12 | 3 | Shorts shelf on Home |

(a) The first run pressed the Search key and walked the results grid in diagonal steps, so
most of that gap is the route, not the interface; on the same route the interface part is
the rail entry (Left plus four Ups became Left plus one) and the Search key. Typing is 21
presses for four letters on both: the keyboard is the same shape as YouTube's, and the
remote's microphone is not wired in (voice search is what saves YouTube TV here).
(b) One of the five is a wasted Up on a card; by hand it is four.

Task 9 was proved with the relay in `e2e/remote.e2e.mjs` (a scripted phone in a second
browser context casts to the TV browser; see `docs/REMOTE-AND-CAST.md`).

### Confusion points

1. **A bar that did nothing.** A starting video shows the bar, but focus was on the video
   root, so arrows and OK did nothing for five seconds. Fixed: arrows seek, OK pauses, Up or
   Down take focus to Play.
2. **Left landed on any rail icon** (the one level with the card). Fixed: the entry of the
   screen being left.
3. **Link-with-phone had no focus** when it opened (Back was the only way out). Fixed.
4. **A cast showed a raw video id** as its toast. Fixed: "Playing from <phone>".
5. **Watch later meant choosing a list.** One press now.
6. **Comments could not be sorted or answered.** Top / newest and replies.
7. Not fixed: nothing says that the Search key is optional; a resumed video gives no
   "resumed at" cue; the keyboard costs five presses a letter.

### Findings by presses saved x how often

Frequency is a guess on a 1 to 5 scale (5 is every session).

| Rank | Finding | Saved | Freq. | Score | State |
|---|---|---|---|---|---|
| 1 | The Shorts shelf on Home (Shorts used to be four screens deep) | 9 | 3 | 27 | shipped |
| 2 | Left into the rail at the current entry | 2 to 4 | 5 | 15 | shipped |
| 3 | Captions three presses from Play instead of five | 2 | 4 | 8 | shipped |
| 4 | Watch later in one press, from a card and from the player | 2 | 4 | 8 | shipped |
| 5 | The dead bar at the start of a video | n/a | 5 | high | shipped |
| 6 | Profile panel in four presses | 2 | 1 | 2 | shipped |
| 7 | Keyboard: five presses a letter | n/a | 5 | high | open |

### Also shipped in this round

Channel Home shelves, comment sort and replies, Watch later and Liked as Library tabs, Play
next and Add to queue on cards. Scenarios, each asserting focus visible, no overlapping
text, no English under it-IT and the Back order: `tasks`, `shelves`, `homeshorts`,
`comments`, `library`, `cardmenu`, `panels`, `drawer` (the watch scenarios also keep at
least 55% of the video uncovered with the controls up).

The "autoplay countdown appears at the end" failure in `tvShots.mjs` was the fixture, not
the app: the DASH set's audio runs 20 ms past its video and the media element stalls half
a second before the end, so it never raises `ended`. The check now raises the event itself
when the media does not.

### Still open

Voice search; a caption style editor; Not interested; Share to phone (the relay carries
phone to TV only); posting a comment; Like / Dislike (the fork's API has no rating call);
feed-style autoplay of unrelated Shorts; a "resumed at" cue; a faster keyboard (suggestions
first, or T9-style rows).

## Round 17: the open rail, and motion at 1080p

### The open rail

The open rail's backdrop was a gradient the CSS minifier folded into the double-position stop
`#0f0f0f 0 68%`, which Chromium 69 does not parse: the whole background was dropped and the
labels were drawn over the hero, the chips and the thumbnails. It is now a solid `#0f0f0f`
surface 420 px wide and the full height, with a separate two-stop gradient edge. The `rail`
scenario asserts the computed background is opaque, that it covers every label and runs the
full height, that the edge is a gradient the engine accepted, and that the collapsed rail has
no panel. Keep gradients on the TV stylesheet to two stops each: the minifier rewrites a
repeated colour into that syntax.

### Motion at 1080p: what the code does

- Shaka 5.3 keeps one video codec per resolution and frame rate: the lowest-bandwidth one,
  then its own efficiency ranking (AV1, VP9, H.264). Nothing in the fork named an order, so a
  set that answers "yes" to AV1 in `MediaSource.isTypeSupported` would play AV1, and the
  2019 Samsung sets decode H.264 and VP9 in hardware but not AV1.
- On Tizen the player now sets `preferredVideo` to H.264 (`avc1`), then VP9 (`vp09`), and
  makes `isTypeSupported` answer "no" for AV1 (`src/lib/player/tvCodecs.ts`). Frame rates are
  not restricted anywhere: 60 fps variants stay in play. A stored order overrides the default
  for a live A/B test: `localStorage.tvCodecOrder = 'vp09,avc1'` (add `av01` to allow AV1).
- While the controls are hidden the bar, the times and the chapter name no longer re-render on
  every `timeupdate`, and the end-time chip's `toLocaleTimeString` is skipped on the TV.
  Nothing else runs per frame: the hidden controls are `visibility: hidden`, the only
  infinite animations are the buffering spinner and the loading skeletons.

### Live check for the next TV session (about one minute)

Build with `TIZEN_DEBUG_BEACON=1 npm run build:tizen`, listener running
(`node scripts/tizenBeaconListener.mjs`), install and open any 1080p60 video.

1. Open the video, wait 20 s. In the listener find the `codecs` line: it lists what the set
   answers to `isTypeSupported` and `canPlayType` for H.264, VP9, AV1 and HEVC. AV1 shows
   `mse=false` on this build (the guard); the line also shows `order=default` or the stored one.
2. Find the `playback` lines (one every 5 s): `variant video=avc1... 1920x1080 fps=60`
   names what Shaka chose, `offered codecs=` and `fps=` what the manifest held. Expect `avc1`
   and 60 for a 60 fps video; anything else means the order did not apply.
3. In the same lines read `frames +N dropped +D fps=F`: F is what reached the compositor over
   the last 5 s. 55 to 60 on a 60 fps video with D near 0 is fluid.
4. If dropped frames are high or F is low, A/B the codec without a rebuild: in the
   beacon's `eval` command (or the page's console) run
   `localStorage.tvCodecOrder='vp09,avc1'`, reopen the video, and compare steps 2 and 3.
5. If both codecs drop frames at 1080p, force 720p once from the quality menu and
   compare F: 60 there means the decoder or the compositor, not the stream; then look for
   what is on screen over the video (the lines `layout` and `screen` of the same minute).

## Round 18: live on the Q60 (2026-12-16, branch `tv-live-18`)

Beacon build over `tizen.bat`, keys through Home Assistant, mute checked after every power-on,
install and video load. Six video loads, all within the budget of four per rolling hour
(UTC: 09:37, 09:42, 09:55, 10:01, 10:38, 10:44). Final package: a clean build (no beacon).

### Frame rate: the verdict is "fluid", no codec change

The set answers yes to H.264, VP9 and HEVC in `isTypeSupported` and `MediaCapabilities`
(supported, smooth, power efficient for VP9 1080p60 and H.264 1080p60); AV1 is yes in the raw
engine and no through the player's guard, and `decodingInfo` says `supported=false` for it.

| Run | Codec | Picture | Window | Frames | Dropped | fps (5 s samples) |
|---|---|---|---|---|---|---|
| 1 | H.264 (default order) | 1080p50 | 145 s | 7 462 | 21 (0.28%) | 44 to 55, about 50 (50 fps video) |
| 1b | H.264, forced 720p | 720p50 | 50 s | 2 595 | 0 | 46 to 53 |
| 2 | H.264 (default order) | 1080p60 | 65 s | 4 231 | 0 | 57 to 63, mean 60.5 |
| 6 | VP9 (`tvCodecOrder=vp09,avc1`) | 1080p60 | 75 s | 5 540 | 17 (0.3%) | 54 to 63 (two catch-up samples above) |

At 1080p the compositor delivers every frame of a 50 or 60 fps stream, with H.264 and with
VP9, and 720p is no better: the decoder and the overlay are not the limit. The default
order stays H.264 then VP9. What the owner saw as "not fluid" is not on this set at this
bitrate; the likely differences from the phone are 60 fps versus the 25/30 fps rungs Auto
passes through while it recovers (below), and the bandwidth estimate dips.

Finding that came out of the A/B: **`vp09` in the stored order matched nothing.** Shaka compares a
preference with the start of the track's codec string, and YouTube's DASH names VP9 `vp9`, so
the override silently kept H.264 (`offered codecs=avc1`). `tvVideoPreference` now names both
`vp09` and `vp9`; with the fix the stored order plays `video=vp9 1920x1080 fps=60 bw=3894k`
(H.264 is 6 461k for the same rung).

### Auto quality at the start

- Old build, video 1: 1080p for the first 3 s, then 144p at t=8 s for about 35 s although the
  floor (`minHeight` 1080) was configured later in the run: the floor was set on `loaded`, after
  the first decisions. Now set on `manifestparsed` as well.
- New build, three loads (4, 5, 6): the first adaptation is 1080p60 every time (`est=50000k`
  anchor), and loads 5 and 6 never left it. Load 4 hit a network stall at the start (estimate
  72 kbit/s, 1080p variants disabled by Shaka: tracks 30, 25, 20), so the ABR had no variant
  that met the floor and took the lowest, 144p, for about 3 s of playback, then climbed back to 1080p60
  once segments flowed again. That is the stall, not the start.
- The beacon now logs every quality decision (`abrevent`: event, time, rung, tracks,
  `minHeight`, estimate) so a dip can be read off the log.

### The rest of the checklist

| # | Item | Result |
|---|---|---|
| 3 | Open rail is opaque | Pass. Panel `::before` rgb(15,15,15), 420 x 1080 from x=0, opaque; with the pseudo-elements made hit-testable `elementFromPoint` returns the rail at 8 of 8 points over the page, the labels sit on it, the edge is a two-stop gradient the engine accepted; the render shows no page text inside 0 to 420 px. |
| 4 | SponsorBlock | Pass after two fixes. Group is in Settings with eight categories; OK cycles Disattivato, Mostra pulsante Salta, Salta automaticamente. Manual: the "Salta: Sponsor" button at (1545, 914) appears inside the segment, OK jumps from 348 to 397.6 s. Automatic on a 306.7 to 393.5 s sponsor segment: skips at 306.4 s. Found: (a) the skip **looped** on the set (a seek to 394.5 s came back as 390.9 s, inside the segment, over and over: the decoder restarts at its keyframe); a skip that lands back inside retries 1.5, 3.5 and 6 s further on and then leaves the segment to play; live: lands at about 400 s and plays on. (b) The owner's synced "disable toast" setting hid the notice on the TV, which has no such setting; the TV now always shows "Saltato: Sponsor" with Undo, at (96, 914) 472 x 76 (bottom left). Undo returned to 306.7 s and the segment played without being skipped again. Settings restored (all categories off). |
| 5 | Subscriptions sort tabs | Pass. "Tutte le iscrizioni" lands on the tab row (Più pertinenti, Nuovi contenuti, A-Z); OK on each reorders the first eight channels (relevance Geopop, Alberto Naska, FORMULA 1; newest Actually Podcast, Geopop, Global Cycling Network; A-Z Actually Podcast, Alberto Naska, Andrea Cars and ...). |
| 6 | QR sign-in / link | Pass. Link screen: QR 440 x 440, code `CR51-BBMR` at 120 px (701 x 126 box), ring 146 x 67 counting 4:54 down; at 0:06 it stayed, at the next sample a new code `J9NH-BHQW` with 4:43. The Quick Connect sign-in code now groups as `XXXX-XXXX` too (that screen shows only signed out; not reachable live). |
| 7 | Regression | Pass. Home (rows, chips), Search (on-screen keys typed "tech": suggestions and 17 results), Channel (Home, Video, Shorts, Dirette, Playlist, 40 cards), Library (Cronologia 62 entries, Guarda più tardi, Video piaciuti, Playlist), Watch: first Right only shows the bar, OK pauses, OK plays, Back hides the bar and stays in the video. Found: channel cards showed "81K views" (YouTube's English text) beside Italian ages; the digits are now worded again ("81K visualizzazioni"). |

Simulator: 760 of 760 on a clean build of this branch.

## Round 19: resume refresh, start path, skipped start (2026-12-21, branch `tv-r19`)

Owner reports: Home does not refresh when the app is reopened, videos take long to start, and a couple of pieces are skipped at the start.

### Cause of the skipped start

Shaka's Tizen device profile sets `gapPadding = 2` (and `stallSkip = 0`). Every stream starts a hair after 0 (`buffered = [0.01-...]`), so the gap controller treats the start as a gap and jumps to `ceil((bufferedStart + 2) * 100) / 100`: `currentTime = 2.01` on every start, and +2 s at every later gap. Evidence in the Chromium 69 sim (`skips` scenario, baseline build): "no segments" case, `currentTime = 2.01 at 695 ms` written by Shaka's gap jump, `jump at 757 ms: 0 -> 2.02`; the same 2.01 write in all four cases. After the fix the write is 0.11 and the trace reads `shaka gapjumped to 0.11`.

Fixes:
- `gapPadding` is 0.1 s on the TV (`src/lib/player/tvStreaming.ts`).
- SponsorBlock auto-skip waits until the picture plays and one second has passed, unless the segment truly starts at 0 (`mayAutoSkip`).
- The saved-position wait on the TV is 1500 ms (web: 300), so a late position does not seek after the first frame.

### Resume refresh

- Home and Subscriptions refresh when the feed is older than 10 minutes, on `visibilitychange`, `pageshow` (persisted), window `focus`, and a timer-gap wake detector (gap over 60 s); also when the screen becomes the top of the stack again.
- Refresh is quiet: rows swap in place and focus stays. When more than half of the front changed, or the focus is deep (index 4 or more) the view returns to the top. An empty result keeps the old rows. Failures retry three times, 8 s apart.
- Subscriptions also re-reads after the background channel refresh of the YouTube.js feed reports batches.

### Start path now shared with the web

The TV watch screen uses the progressive plain-first page (`progressive: true`): the plain streams start the player, the YouTube.js session starts after the first frame (`playing` is the fallback on Chromium 69, which has no `requestVideoFrameCallback`), late details merge in (`mergeWatchDetails`). It also uses the history wait started with the load (1.5 s cap on the TV), the blob manifest MIME (no HEAD), and the 1 s start buffer. `autoFloor.ts` and `tvCodecs.ts` are untouched. Progressive is enabled for the TV; it was exercised by the harness (`watchProgressive.mjs --tv 1`) and the sim in Invidious mode, not yet on the real TV.

### Numbers

Harness (`watchProgressive.mjs --tv 1`, mocked YouTube, plain 650 ms, details 9000 ms, medians of 3):

| Mark | Before | After |
|---|---|---|
| title on screen | 11712 ms | 2303 ms |
| player load | 10658 ms | 750 ms |
| first frame | 12575 ms | 1569 ms |
| first playhead move | 12379 ms | 3031 ms |
| details ready | 21610 ms | 11627 ms |

Sim `skips` scenario: before, every case wrote `currentTime = 2.01` at the start (3 of 4 with an unneeded jump); after, 0 seeks past 0.5 s without segments, a segment from 0 is skipped 1.4 s into playback, a segment at 0.4 s waits 1249 ms after the picture, a segment at 3 s skips once at its end.

Simulator: 792 of 792 (788 plus the four skips checks that failed only because earlier scenarios had saved a playhead; the scenario now turns saving off). Before this branch the baseline was 755 of 760: the HISTORY fixture mapped every title to one channel, which broke the five chip checks; fixed in the fixture. Also run: `build:tizen`, `tizenCompatibility`, `npm test` (745 pass), eslint on touched files, `webrOffline`.

### Debug beacon

`TIZEN_DEBUG_BEACON=1` adds three kinds. `startup`: every startup mark plus `player.load`, media events, seeking/seeked and Shaka gapjumped/stalldetected/buffering/variantchanged for the first 30 s of each video. `skips`: SponsorBlock decisions, the saved position (`player.load at start position N`, `late saved position`, `saved position missed the 1500 ms wait`) and every seek. `resume`: wake signals, placement, refresh timings. Each kind has a 300-line budget.

### To check on the real TV

1. Open any video; in `/tmp/tizen-console.log` read the `[skips]` lines: expect `shaka gapjumped to` about 0.11, never 2.0x, and no `seeking ... to <start>+2`.
2. `[startup]`: `plain-ready`, then `player-load` within about 1 s, `first-frame` (via `playing` on Chromium 69), `details-ready` after it.
3. Close the app (or leave it in the background) for over 10 minutes and reopen: `[resume]` lines `signal visible|wake`, `home placement keep|top changed=...`, `home refreshed in N ms`, `subscriptions refreshed`.
4. A jump after the first frame with `saved position missed the 1500 ms wait` followed by `late saved position` is the late saved position, not the gap padding.
5. SponsorBlock skips read `sponsor <category> a-b auto skip to X` and only after the picture plays.

## Round 20: the lock-up and the slow start (2026-12-22, branch `tv-r20`)

Measured on the Q60 (Tizen 5.5, 1080p60 clip) with the debug beacon. The desktop simulator showed none
of this: its numbers are not evidence about the set.

| | before | after |
|---|---|---|
| first frame | 20.6 s | 3.7 s |
| main thread blocked, per 5 s | 1000-1700 ms | 1-190 ms |
| bundle | 8.8 MB | 7.4 MB |

- **Segments are fetched with XHR, not fetch.** Reading a fetch stream froze the page 0.65-1.5 s per
  4 MB segment, which also blocked the remote. `Player.svelte` registers `shaka.net.HttpXHRPlugin` on Tizen.
- **YouTube's player script is no longer analysed at start.** `/player` is asked with a signature
  timestamp computed from the date; the script is loaded (`ensurePlayer`) only for a SABR stream.
- **Home asks the related lists from `/next` alone** (`getRelatedYTjs`). It used to open four or five
  videos in full, streams and playback token included, on every load.
- **A stuck decoder is nudged.** After an underrun the set can sit at readyState 4 with 34 s buffered and
  a still picture; a 0.2 s seek (`nudgeDue`) restarts it. Back buffer 20 s.
- **The app lets go of the decoder when hidden** and reopens the video at the same position.
- **Start position:** `startAt` on the player; a time from the phone or a link wins over the saved position.
- **Layout:** the hero's text stands on the chips; the channel page's shelves align with the page and run to
  the screen edge; Home has a house icon and Subscriptions its own; "Restore hidden channels" shows only
  when there are some; the playlist step of the card menu has its own title.

The beacon prints a `health` line every 5 s: free memory, heap, seconds buffered, blocked time.
The simulator's fixed waits fail at random on a loaded machine: rerun a failed scenario alone first.
