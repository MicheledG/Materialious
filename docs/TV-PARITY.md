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
