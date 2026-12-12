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
| Library: Watch later, Liked | partial | They show as ordinary playlists when the account has them; no dedicated tab | `library` |
| Search: on-screen keyboard | done | Voice-less keyboard, Search key | `search` |
| Search: suggestions | done | Suggestions while typing | `search` |
| Search: history | done | Recent searches on an empty box | `search` |
| Search: empty and error | done | "No results", "Could not load this" | `states` |
| Search: voice | missing | The remote's microphone is not wired in | |
| Channel: Videos | done | Grid with continuation | `tabs` |
| Channel: Shorts | done | Vertical thumbnails, five a row | `tabs` |
| Channel: Live | done | Streams grid | `tabs` |
| Channel: Playlists | done | Channel playlists | `tabs` |
| Channel: Home | partial | Videos is the landing tab; no featured shelves | |
| Channel: subscribe | done | Subscribe / Subscribed button | `tabs` |
| Watch: controls | done | Play, seek 10 s, previous / next, speed, quality, autoplay | `watch` |
| Watch: seek with storyboard thumbnails | done | Preview above the bar and in the seek HUD | `panels` |
| Watch: chapters | done | Ticks on the bar, chapter name, chapter menu | `watch`, `panels` |
| Watch: captions menu | done | Track list, off, on | `watch` |
| Watch: caption position | done | Captions rise above the single control block while the controls are open | `panels`, `drawer` |
| Watch: controls leave the video visible | done | Title top-left, bar and one button row over top and bottom scrims; at least 55% of the video stays uncovered | `drawer` |
| Watch: up-next drawer | done | Collapsed to a heading at the bottom edge; Down from the buttons pulls it up over a dimmed video, Up or Back puts it away | `drawer` |
| Watch: quality, speed | done | Menus on the bar | `watch` |
| Watch: like / dislike | missing | The fork's API has no rating call (web neither); the count shows in the description panel | |
| Watch: subscribe | done | In the More menu on the button row; state read from the account | `panels` |
| Watch: save to playlist | done | More menu, lists personal playlists, confirms with a toast | `panels` |
| Watch: autoplay | done | Toggle on the bar | `watch` |
| Watch: up next | done | Drawer of the playlist or recommendations | `watch`, `drawer` |
| Watch: end-screen countdown | done | Next video card, 5 s, OK plays, Back cancels | `watch` |
| Watch: description panel | done | Views, likes, age; lines scroll; a timestamp line seeks | `panels` |
| Watch: comments | partial | Top comments, paged; no replies, no sort, no posting | `panels` |
| Shorts | partial | Channel Shorts tab opens a vertical player; Up / Down move between clips, Back leaves; no Home shelf, no feed-style autoplay of unrelated clips | `tabs` |
| Settings | partial | Autoplay, speed, quality, captions rules, PIN, sign out; no caption style editor | `settings` |
| Link with phone / remote pairing | in progress | Another agent is working on it; only the Quick Connect sign-in exists here | |
| Back behaviour | done | Menu, then controls, then screen; Home asks twice before exit; a short leaves at once | `tabs`, `panels`, `cardmenu`, `watch` |
| Focus memory: per row | done | Up / Down return to the card a row was left from | `memory`, `subscriptions` |
| Focus memory: per screen | done | Right from the rail and Back from a screen return to the card left | `memory`, `subscriptions` |
| Loading skeletons | done | Home hero and rows, page grids, the channel strip | `memory` |
| Error and empty states | done | One status component with Retry | `states` |
| Long press / menu key | done | Hold OK or press the menu key: Play, Add to playlist, Open channel, Remove from history | `cardmenu` |
| Long press: other actions | missing | Not interested, Share, Play next | |

Counts: see the end of the file, kept in step with the table by hand.
