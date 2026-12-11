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
| Miniplayer when navigating | same | but its chrome (`PlayerPip`) is still BeerCSS |
| I opens the miniplayer | missing | needs a navigation decision |
| Autoplay countdown with Cancel | missing | the next video starts at once (`goToNextVideo`) |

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
| Player pinned at the top while the page scrolls (phone) | missing | a sticky attempt did not pin in a live check and was removed; needs a debug session with a loaded player |
| Theatre mode | same | button and T |

## Feed, subscriptions, history

| Behaviour | Status | Note |
| --- | --- | --- |
| Chips (All, Today, Live, Videos) | same | one scrolling row, no wrapping at 200% text |
| Duration badge, Live badge | same | |
| Red progress bar on watched videos | fixed | read from the watch history (`queueGetWatchHistory`); feed items carry none |
| Date and views under the title | same | |
| Scroll position restored on Back | fixed | content scrolls in its own container, so SvelteKit's restoration never ran; `scrollMemory.ts` |
| Channel avatar on each card | differs | cards show text only |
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

1. Sticky phone player.
2. Autoplay countdown overlay with Cancel and Play now (player is legacy markup; needs a peek at the next video before it ends).
3. Miniplayer chrome and the `I` shortcut (`PlayerPip` is BeerCSS).
4. Channel avatar and a three-dot menu on feed cards; hover preview.
5. Player controls themselves are BeerCSS inside the new shell (a rewrite, not a delta).
