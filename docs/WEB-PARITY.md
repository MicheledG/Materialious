# Web parity with YouTube (new interface)

Audit of the new interface (shadcn-svelte, behind "New interface (experimental)") against YouTube on desktop web and on the phone site/app. Status: **same** (already behaves like YouTube), **fixed** (changed in this pass), **differs** (works, but not like YouTube), **missing**. Method: Playwright against a local dev server pointed at the live backend (light and dark, 390 and 1280 px, 200% text), plus unit tests for the logic.

## Player

| Behaviour | Status | Note |
| --- | --- | --- |
| J / L seek 10 s, left / right 5 s, up / down volume | same | |
| K play and pause, M mute, T theatre | fixed | `Player.svelte`, helpers in `src/lib/player/shortcuts.ts` |
| 0-9 jump to tenths, Home / End | fixed | live streams are skipped |
| `<` / `>` step the speed list | fixed | 0.25 ... 2, a custom speed moves to the nearest listed one |
| `,` / `.` frame step | same | steps even while playing (YouTube: only paused) |
| F fullscreen, C captions | same | |
| Double-tap seek, hold for 2x, double-click fullscreen | same | `gestures.ts` |
| Pinch in fullscreen: fill the screen / fit | fixed | `pinchFill` in `gestures.ts`, cropped with `object-fit: cover`, reset on leaving fullscreen |
| Chapters on the seek bar with hover preview | same | storyboard preview, chapter title |
| Seek bar: thin bar, small round thumb that grows on hover and while dragged | fixed | new interface only (`.player-slider.yt`, `global.css`); the bar thickens 3 to 5 px under the pointer |
| Preview above the thumb: storyboard frame, chapter name, time; also while dragging on a phone | fixed | the same tooltip follows the thumb while dragged and stays up while the finger is down; time only when the video has no storyboard; storyboard = smallest one at least 160 px wide (`storyboard.ts`) |
| Speed / quality / captions menus | same | |
| Miniplayer when navigating | same | chrome is stock shadcn in the new interface (`MiniPlayerDetails.svelte`) |
| Phone: drag the pinned player down to minimise, drag the miniplayer up to expand | fixed | `miniDrag.ts` (action) and `miniDragLogic.ts` (pure): follows the finger, settles with the flick speed (flick over 0.45 px/ms or 30 % of the height down; 40 % up), the video is never reloaded because the layout keeps the same `Player`; tap on the miniplayer still opens the video |
| I opens the miniplayer | fixed | on the watch page it goes back (or home) so the player shrinks; in the miniplayer it reopens the video; needs the Mini player setting on |
| Autoplay countdown with Cancel and Play now | fixed | 5 s overlay in the player (`autoplayCountdown.ts`); seeking cancels; only when something would play next; Android TV keeps the instant start |
| Touch controls over the picture | fixed | coarse pointer, new interface: light scrim; captions, cast and settings top right; play/pause in the middle, previous and next when there is a queue or playlist; `time / total` and chapter name bottom left, full screen bottom right; seek bar on the bottom edge. Picture in picture, fit to window and hide controls are in the settings menu; the end-time clock only in full screen. TV screen and embeds keep their own controls |
| Mouse controls | fixed | plain icons on a gradient, seek bar full width right above the button row |

## Watch page

| Behaviour | Status | Note |
| --- | --- | --- |
| Description card, views and date, keywords | same | |
| Collapsed description shows its first lines and "More" | fixed | |
| Chapters list | same | |
| Comments: sort, replies | same | |
| Comments load while scrolled, no inner scroll box | fixed | `inview` action |
| Related list loads while scrolled | fixed | was a "Show more" button; ends when YouTube has no more |
| No top bar on the phone watch page | fixed | |
| Player pinned at the top while the page scrolls (phone) | fixed | CSS in `tailwind.css` under a container query on `[data-newui-pin]`; the scroller is the shell's `div.overflow-y-auto`; checked with a mock player block (stuck at the scroller's top) |
| Theatre mode | same | button and T |
| Actions under the video on a phone | fixed | labelled buttons in one row that scrolls sideways; like and dislike (Return YouTube Dislike) in one segmented control |
| Subscribe button | fixed | "Subscribed" opens a menu with the bell levels and Unsubscribe; watch and channel page share `SubscribeButton.svelte` |
| Comments on a phone | fixed | folded to the count and the top comment |

## Feed, subscriptions, history

| Behaviour | Status | Note |
| --- | --- | --- |
| Chips (All, Today, Live, Videos) | same | one scrolling row, no wrapping at 200% text |
| Duration badge, Live badge | same | |
| Red progress bar on watched videos | fixed | read from the watch history (`queueGetWatchHistory`); feed items carry none |
| History on a phone | fixed | short rows under day headings (`dayLabel.ts`) |
| Date and views under the title | same | |
| Scroll position restored on Back | fixed | content scrolls in its own container, so SvelteKit's restoration never ran; `scrollMemory.ts` |
| Channel avatar on each card | fixed, partly | shown only when the avatar is known (cache or the item's own thumbnails); a feed item carries none and no per-card request is made, so many cards have none. Decision: no letter placeholder |
| Hover preview | missing | optional |

## Search

| Behaviour | Status | Note |
| --- | --- | --- |
| Suggestions while typing, history when empty | same | stock Command |
| Remove a history entry | fixed | |
| `/` and the search keybind open the search | fixed | |
| Results as a list (thumbnail beside the text) | fixed | `layout="list"` on `ItemGrid`; stacked on phones |
| Filters, type chips | same | one scrolling row |
| Query kept in the search box on the results page | fixed | shown in the header, selected when the dialog opens |

## Channel, playlists, navigation

| Behaviour | Status | Note |
| --- | --- | --- |
| Banner, tabs, About, sort chips | same | sort order is Latest, Popular, Oldest as in YouTube |
| Playlists, history pages | same | delete is in the playlist card's menu; the source shows only when the list mixes two |
| Sidebar collapsible, drawer on phones | same | |
| Search icon in the phone top bar | fixed | |
| Focus rings on cards and story avatars | fixed | BeerCSS removes the box-shadow, so the ring is `!important` |
| PWA standalone, share target | same | `display: standalone`, `/share` |
| Pull to refresh off the content scroller | fixed | `overscroll-y-contain` |
| PWA theme colour follows the neutral theme | fixed, partly | the `theme-color` meta follows light and dark while the new interface is on (`Shell.svelte`); the manifest colour (install splash) is still the old purple, one static value for both interfaces |

## Round 3 (decisions)

- Miniplayer on navigating away: already how the watch page behaves while "Mini player" is on (`playerMiniplayerEnabled`, default on in the store, so on in the new interface too). A video that is playing keeps playing in the miniplayer; a paused or unstarted one is closed. No change needed.
- Card overflow menu: stock DropdownMenu on every video card (Add to playlist as a submenu of the account's playlists, Copy YouTube link, Open channel). Hidden while selecting. `VideoMenu.svelte`.
- Avatars for feed cards: not done. Invidious has no cheap channel lookup (the channel endpoint returns the whole channel), so up to 20 extra requests per feed view would be needed. Avatars show only when already known.
- Hover preview: skipped (bandwidth, rate limit).

## Round 4 (decisions)

- Captions: the language of a video is its original audio's first, so the caption rules (Italian: off) hold on dubbed videos; the original track also plays by default there. Text is joined as YouTube does (no space before punctuation, `>>` starts a line, punctuation-only cues dropped), a roll shows at most two lines each in its own tight box, and machine-translated cues roll word by word. Same behaviour as the native app (commit 3a3af2a in the native repo); details in `docs/CAPTIONS.md`.
- Seek bar: the visual change is for the new interface only; the legacy BeerCSS bar is untouched. The preview is one tooltip for hover and drag, drawn from the storyboard the page already loads (no new request); without a storyboard it shows time (and chapter) only.
- Miniplayer drag: phone width only (below 56 rem, as the pinned player), and only with the "Mini player" setting on. Minimising is the same step as the `I` key (back, or home when there is no history). Controls inside the player keep their own touches: the seek bar and buttons never start a drag. Touch only; the mouse keeps the click on the miniplayer.
- Startup: see "Startup speed" below. Metadata, stream lookup and the caption token are asked together; comments, related videos and the channel page are not in the way of the first frame.
- Avatars on feed cards stay undone (no cheap lookup). Frame step while playing stays as it is (YouTube steps only when paused; harmless).

## Round 5 (audit and decisions)

Method: code reading of the new interface against YouTube desktop web and mobile web (phone and 1280 px), plus mocked-only screenshots. No live YouTube load was made (the household budget was spent on 2026-12-11), so each delta below is judged from the code and the mocked pages. Deltas ranked by how often a user meets them.

| # | Area | Delta | Status |
| --- | --- | --- | --- |
| 1 | Home | Chips (All, Today, Live, Videos), grid density, no Shorts shelf in the feed (Shorts are a Channel tab and the `/shorts/<id>` route, or hidden by the setting) | chips and density same; Shorts shelf missing (needs a feed that carries Shorts; not cheap) |
| 2 | Watch | Next and previous video from the keyboard (YouTube: Shift+N, Shift+P) | fixed |
| 3 | Watch | Lock screen / notification: play state, scrubber position, next button (the Media Session API had metadata and seek handlers only; next showed only inside a playlist) | fixed |
| 4 | PWA | Install identity: manifest theme and splash colours were the old purple, icons were the old purple mark | fixed |
| 5 | PWA | Long-press the launcher icon: shortcuts (YouTube app: Explore, Subscriptions, ...) | fixed (Subscriptions, Playlists, History) |
| 6 | PWA | Opening youtube.com links in the installed app | not possible for a page (see below); share sheet works |
| 7 | Watch | Description expand, comments with replies, chapters panel and list, playlist panel, theatre mode, share defaulting to the youtube.com link (`youtubeFirst`), autoplay countdown, end screen, double-tap seek, pinch to fill | same (earlier rounds) |
| 8 | Watch | Keyboard k, j, l, f, m, c, `<`, `>`, digits, Home, End, t, i | same |
| 9 | Shorts | Vertical swipe player (swipe up for the next Short, comments sheet) | missing: `/shorts/<id>` plays one Short in the normal player; a swipe feed needs a Shorts source |
| 10 | Subscriptions, You (history, playlists), Search (filters, suggestions), Channel | | same; unchanged since round 3 |
| 11 | Feed cards | Channel avatars, hover preview | missing, by decision (no cheap lookup, bandwidth) |

### Decisions

- Shift+N goes to the next video as the lock-screen next button does: the queue first, then the playlist, then the first related video, whether or not "autoplay next" is on (`goToNextVideo(..., force)`); autoplay at the end of a video still honours the setting. Shift+P is the previous playlist entry, nothing outside a playlist.
- Media Session: `playbackState` and `setPositionState` follow play, pause, seek, rate and metadata events (`mediaPositionState` in `src/lib/player/shortcuts.ts` returns nothing for a live stream or unknown duration, which the browser would throw on). Previous track stays playlist only; next track is always there.
- PWA identity: `theme_color` `#2A1480` and `background_color` `#0D0530`, the two ends of the native app's launcher icon gradient. Icons are drawn from that icon (`scripts/pwaIcons.mjs`): maskable 512 (full bleed, mark inside the safe circle), any 512 and any 192 (rounded tile). `apple-touch-icon` added. The in-page `theme-color` meta keeps following light and dark.
- youtube.com links: `handle_links`, `launch_handler` and `protocol_handlers` do not let a site claim another origin's links. The only route is `scope_extensions`, which needs a manifest on youtube.com itself. `handle_links: preferred` and `launch_handler` are set so links to this site reuse the open window; the share sheet (`share_target` to `/share`) stays the way to hand a YouTube link to the installed app. A `web+youtube` protocol handler was left out: nothing links to it.


## Startup speed

Measured with `scripts/liveStartup.mjs` on the dev server, plain-clients path, one live load per run; the stages are the `[Startup]` debug marks (`src/lib/startupTiming.ts`, also in `window.__startup`).

Dev server with the backend (`PUBLIC_BUILD_WITH_BACKEND=true`), video `jNQXAC9IVRw`, headless Chromium, two live loads in total (one before the change, one after). Times are milliseconds from opening the watch page.

| Stage | Before (sequential) | After (together) |
| --- | --- | --- |
| backend plain lookup answered | 2982 | 2127 |
| page's own `/player` answered | 3110 | 2121 |
| page's own `/next` answered | 3794 | 2606 |
| channel avatar | 3937 | 2623 (read from the page's own answer, no request) |
| page ready (title, description, related) | 3938 | 2624 |
| stream ready to hand to the player | 15076 | 2640 |
| first frame | not recorded (the run was interrupted by a hot reload) | 4946 |

What changed, in `getVideoPageYTjs` and `getWatchPlayer`:

- The plain lookup, `/player` and `/next` are asked together (they used to be asked one after the other: 2982 + 128 + 684 ms of round trips before the page was ready, now the slowest one, about 2.1 s plus its share).
- The channel page request for the avatar is gone: the avatar is in the page's own `/next` answer (a request is made only when it is not).
- The caption token (a BotGuard run, 11 s on the cold backend of the first load, 0.45 s on the warm one of the second) starts as soon as the plain lookup lists captions and no longer holds the stream: the video is handed over without captions and `captionsReady` fills them in when the token is in. This is the biggest item on a cold backend; the before/after figures are not comparable for it, because the second load found the backend warm.
- The playlist is loaded while the video is looked up, not before it; DeArrow waits at most 0.8 s for its title; comments and related videos were already off the path (comments stream, related come with `/next`).
- The session for the page's own requests (`getInnertube`) no longer sits in front of the plain lookup. Not measured separately (the live-load budget was used up); on a warm session it costs nothing.

After the stream is handed over, the rest is the player itself: 0.4 s to mount it and start `player.load`, 1.7 s to load the manifest and the first segments through the proxy, 0.2 s to the first frame.


## Live checks on the deployed build

- Phone (390 px): the player stays pinned at the top of the scrolling content (scroller top 0, player top 0 after scrolling 600 px).
- Desktop: K toggles play, `>` and `<` step the speed 1 to 1.25 and back.
- Settings > Player shows x1.5 while the stored value is 1.5, as the player applies.
- Not verifiable: the live player failed to start the video in headless Chromium on both loads (the playback-failed card), so the countdown overlay and the miniplayer chrome were not seen on a playing video.

## Remaining, ranked (after round 4; round 5 adds below)

1. Avatars on feed cards need a cheap channel lookup from the API.
2. Visual check of the countdown and the miniplayer chrome on a playing video: done in round 4 on a mocked playing video (`watch-countdown`, `watch-mini-drag` in `scripts/newuiShots.mjs`); the live player still fails to start in headless Chromium.
3. Player controls themselves are BeerCSS inside the new shell (a rewrite, not a delta).

Round 5 leaves: a Shorts shelf on the feed and a swipe Shorts player (1, needs a Shorts feed source), feed avatars, hover preview, and a visual check of the lock screen on a real phone (the Media Session cannot be photographed headless).

## Round 6 (task-based usability test, phone, tablet, desktop)

Method: `scripts/usabilityWalk.mjs` runs eleven tasks per interface (classic and new) on the mocks of `scripts/newuiShots.mjs`, no request leaves the machine. Every tap is a step; a step on a target under 44 px (touch) or one that needed a scroll is a confusion point. `scripts/tabletAudit.mjs` measures overflow, small targets, clipped boxes, the watch layout and the player control row. Viewports: phone 390x844, iPad Pro 11 portrait 834x1194 and landscape 1194x834 (plain and with the Macintosh UA of desktop-class mode), desktop 1280x800 and 1920x1080. Chromium for all, WebKit for the iPad envs (baseline only).

Tasks: 1 subscriptions to play, 2 search, filter, channel, 3 chapter seek, 4 Italian captions, 5 speed, 6 add to playlist, 7 resume from history, 8 share link, 9 cast, 10 switch profile, 11 hide Shorts.

### Steps per task (confusion points), before then after

| Env | UI | Task 2 | Others |
| --- | --- | --- | --- |
| phone | classic | 7 (3) to 7 (1) | 3,4,6,8,10 each lose 1 point |
| phone | new | 8 (3) to 8 | 3 to 11 each lose 1 to 2 points |
| iPad portrait | classic | 6 (3) to 6 (1) | |
| iPad portrait | new | failed (5 steps) to 6 (1) | |
| iPad landscape | classic | 6 (3) to 6 (1) | |
| iPad landscape | new | failed to 6 (1) | |
| desktop 1280 | new | failed to 6 | |

Task 2 failed on the new interface at every width above phone: after a search the dialog closed, focus went back to the search button and reopened the dialog. Fixed. Task 10 on the new interface at desktop and iPad portrait failed once in a parallel run and passed alone (2 steps); it is timing noise of the parallel runs, not a regression.

### Findings, ranked by severity times frequency

| # | Viewport | Finding | Status |
| --- | --- | --- | --- |
| 1 | all, new | Search dialog reopens after a search (task 2 failed) | fixed (`onCloseAutoFocus` prevented) |
| 2 | iPad (Mac UA), classic | Player control row overflowed: buttons pushed past the right edge | fixed (fixed 2.75 rem buttons, `min-width: 0` rows) |
| 3 | touch, both | 20 to 60 targets per page under 44 px | fixed for buttons and chips (`pointer: coarse` rules, both stylesheets); text links inside cards stay (the card is one big link) |
| 4 | iPad portrait, both | Related list sat as one narrow column below the comments | fixed: classic 3 columns, new 2 columns, related before comments |
| 5 | all, card | "views views" duplicated suffix | fixed (`viewsLabel`) |
| 6 | iPad landscape, classic | Related card meta line clipped on the right | fixed (`min-width: 0` on the author block) |
| 7 | iPad landscape, new | Related column beside the video, cards in tiles at `@2xl`, rows at `@4xl` | done |
| 8 | desktop | 29 to 110 targets under 44 px (pointer is fine, size is not a touch issue) | left as is |

### Remaining

1. About 20 targets per touch page remain under 44 px, mostly text links inside cards (title, author) that duplicate the card link.
2. Player settings panel lists many controls hidden while closed; the audit counts them as cut off (false positive, they are in a closed dialog).
3. WebKit after-run not repeated; baseline WebKit showed the same control-row overflow, covered by the Chromium Mac-UA envs.
4. A real iPad is the only proof of the layout fixes; the headless run models it with the Macintosh UA.

Shots: `design/shots/web-parity-6/` (before and after, iPad portrait and landscape, both interfaces).

## Round 7 (WebKit, touch targets, Shorts, Watch later, resume)

Method as round 6, on the mocks only (no live YouTube load). The walk now runs three processes at a time with a 15 s wait (`--wait`), because the one-at-a-time run on a dev server took hours and the first parallel run failed tasks on timeouts alone. Before = `origin/main` at 59bec57d, after = this branch, same scripts, the "before" mocks without Shorts (`MOCK_NO_SHORTS=1`).

### Scores

| | Before | After |
| --- | --- | --- |
| Walk, tasks passed (Chromium phone, iPad P and L, desktop 1280 and 1920, both interfaces) | 110 of 110 | 110 of 110 |
| Walk, WebKit iPad Pro 11 (P and L, both interfaces; player tasks n/a) | 32 of 32 | 32 of 32 |
| Confusion points, phone classic / new | 11 / 14 | 11 / 11 |
| Confusion points, iPad portrait classic / new | 9 / 13 | 8 / 6 |
| Confusion points, iPad landscape classic / new | 8 / 12 | 8 / 5 |
| Confusion points, WebKit iPad classic / new | 6 / 10 | 5 / 3 |
| Targets under 44 px, feed + search + channel + watch, summed over every touch env and both engines | 1205 | 0 |
| Same, desktop 1920 (pointer; not a touch problem) | classic 91 / 109 / 61 / 33, new 39 / 29 / 46 / 23 | classic 43 / 109 / 61 / 33, new 33 / 29 / 46 / 23 |

WebKit showed no WebKit-only layout or overflow problem: its small-target counts differed from Chromium's by one or two (the same text link), and the Chromium fixes carried over. The headless WebKit build has no media pipeline, so the player tasks (3 to 5) and the resume toast are Chromium only.

### What was wrong with touch targets, and what changed

- Buttons rendered as a trigger (tooltip, menu, popover) carry the trigger's `data-slot`, not `button`, so the round 6 rule missed every icon button in the header, the watch actions and each card menu (36 and 32 px). The rule now also matches `[data-slot$='-trigger']`.
- The new interface's icon rail was 32 px of button in a 48 px rail: on a coarse pointer the rail is 60 px wide and its buttons 44 px. The phone top bar logo is a `Button`.
- Classic cards: one tap area per card, as YouTube has. The title link is stretched over the card (`::after`), the avatar opens the channel, the menu button opens the menu, the author's name (a 17 px line) hands its tap to the card, and the mark-watched chip (also in the menu) is hidden. Only on a coarse pointer; a mouse keeps its links.
- Links that stay links get a 44 px box: `a.button`, `a.chip`, `button.chip`, the channel row and a comment's author name on the watch page, the author in the Shorts player.
- `tabletAudit.mjs` skips a control with `pointer-events: none` (not a target) and measures a stretched link as the card it covers, and lists each small target (`smallDetail`).
- The "more_vert clipped at right=1231" lines in the classic iPad landscape audit are the notifications drawer sitting off screen, not a card. A false positive, as the player settings panel is.

### Shorts

- Source as the native app: the Shorts of the subscription feed (`isShortItem`, `lib/shorts/shelf.ts`). Invidious has no Shorts recommendation, so with few subscriptions the shelf is short.
- Shelf on Home in both interfaces (`/subscriptions`, and `/` for an Invidious account, which loads the feed once if it is not there), under the chips, hidden when Hide Shorts is on, on the Android TV classic page (it has its own) and under any chip but All. A clip in the shelf is not repeated in the grid.
- `/shorts?v=<id>` is a full-screen layer under the body: scroll-snap vertical pager, one `Player` (new `short` prop: from the start, looping), neighbours show their picture, a tap pauses and resumes, the vertical swipe stays the pager's (`touch-action: pan-y`). Close button and Escape. The shared player's controls are hidden in it. `/shorts/<id>` (links from youtube.com) still opens the normal watch page.
- Checked with real touch input: swipe moves to the next clip, one video element, tap pauses and resumes (`scripts/web7Shots.mjs`). Not done: comments, progress line, loading more pages of the feed while swiping.

### Watch later, resume toast

- "Watch later" is the first item of the card menu in both interfaces: one tap saves to the private playlist of that name (found by id `WL` or by title in English or Italian), made on first use on the Materialious account, else the Invidious one (`lib/watchLater.ts`). A toast names the list. Verified against the mock: one POST to the list titled Watch later.
- "Resumed at mm:ss" toast when the player starts from the watch history and the position is at least 5 s; not for a link's `t`, a recovery reload or a Short.

### Shots and scripts

`design/shots/web-parity-7/`: `before/` and `after/` (desktop 1920 both interfaces, iPad Chromium and WebKit), `features/` (shelf, pager, menu, toast, resume). `scripts/web7Shots.mjs` runs the round's checks; `usabilityWalk.mjs --wait`, `tabletAudit.mjs` (shorts page, details).

### Remaining

1. A real iPad is still the only proof of the viewport behaviour (`viewportSync.ts` and `/diag` untouched; the Chrome width bug is under diagnosis).
2. Shorts: comments, progress, paging the feed, and a portrait test on a real device (the mock clip is a generated pattern).
3. Desktop (pointer) small targets are unchanged by design.
4. Classic `/` (popular) is still the old list in the new interface.

## Rotating a tablet

`scripts/orientationCheck.mjs` loads the watch page in portrait, resizes the viewport to
landscape and back, and asserts that the top bar, the main column and the player follow, in
WebKit (iPad Pro 11 descriptor) and Chromium, classic and new interface, on the mocks of
`newuiShots.mjs`. Every layout decision in the app is a CSS media query or a listener on
`resize`, so the page itself re-lays out in all four runs. What an iPad can still do is keep
the layout viewport of the previous orientation (the page stays at the portrait width with an
empty band beside it); `src/lib/viewportSync.ts` re-applies the viewport meta on
`orientationchange`, `resize` and `visualViewport` changes when the layout width disagrees
with the visual viewport. A real iPad is the only place that proves it. The headless WebKit
build has no media pipeline, so the script removes `MediaSource` there.
