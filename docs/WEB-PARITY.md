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
| Speed / quality / captions menus | same | |
| Miniplayer when navigating | same | chrome is stock shadcn in the new interface (`MiniPlayerDetails.svelte`) |
| I opens the miniplayer | fixed | on the watch page it goes back (or home) so the player shrinks; in the miniplayer it reopens the video; needs the Mini player setting on |
| Autoplay countdown with Cancel and Play now | fixed | 5 s overlay in the player (`autoplayCountdown.ts`); seeking cancels; only when something would play next; Android TV keeps the instant start |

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

## Feed, subscriptions, history

| Behaviour | Status | Note |
| --- | --- | --- |
| Chips (All, Today, Live, Videos) | same | one scrolling row, no wrapping at 200% text |
| Duration badge, Live badge | same | |
| Red progress bar on watched videos | fixed | read from the watch history (`queueGetWatchHistory`); feed items carry none |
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
| Playlists, history pages | same | |
| Sidebar collapsible, drawer on phones | same | |
| Search icon in the phone top bar | fixed | |
| Focus rings on cards and story avatars | fixed | BeerCSS removes the box-shadow, so the ring is `!important` |
| PWA standalone, share target | same | `display: standalone`, `/share` |
| Pull to refresh off the content scroller | fixed | `overscroll-y-contain` |
| PWA theme colour follows the neutral theme | differs | manifest colour is the old purple |

## Round 3 (decisions)

- Miniplayer on navigating away: already how the watch page behaves while "Mini player" is on (`playerMiniplayerEnabled`, default on in the store, so on in the new interface too). A video that is playing keeps playing in the miniplayer; a paused or unstarted one is closed. No change needed.
- Card overflow menu: stock DropdownMenu on every video card (Add to playlist as a submenu of the account's playlists, Copy YouTube link, Open channel). Hidden while selecting. `VideoMenu.svelte`.
- Avatars for feed cards: not done. Invidious has no cheap channel lookup (the channel endpoint returns the whole channel), so up to 20 extra requests per feed view would be needed. Avatars show only when already known.
- Hover preview: skipped (bandwidth, rate limit).

## Live checks on the deployed build

- Phone (390 px): the player stays pinned at the top of the scrolling content (scroller top 0, player top 0 after scrolling 600 px).
- Desktop: K toggles play, `>` and `<` step the speed 1 to 1.25 and back.
- Settings > Player shows x1.5 while the stored value is 1.5, as the player applies.
- Not verifiable: the live player failed to start the video in headless Chromium on both loads (the playback-failed card), so the countdown overlay and the miniplayer chrome were not seen on a playing video.

## Remaining, ranked

1. Avatars on feed cards need a cheap channel lookup from the API.
2. Visual check of the countdown and the miniplayer chrome on a playing video.
3. Player controls themselves are BeerCSS inside the new shell (a rewrite, not a delta).
