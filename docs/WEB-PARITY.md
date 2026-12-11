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

## Remaining, ranked

1. Hover preview on feed cards; three-dot menu on cards.
2. Avatars for feed cards need the API to return them (or a batched channel lookup).
3. Visual check of the countdown and the miniplayer chrome on a playing video (no live loads were available; logic is unit tested).
4. Player controls themselves are BeerCSS inside the new shell (a rewrite, not a delta).
