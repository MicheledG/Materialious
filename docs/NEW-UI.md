# New interface

Spec: `design/proposals/new-ui-phone-web` and `design/proposals/new-ui-tv`, variant A. This note decides how it is built. The first slice is phone, tablet and desktop (web, PWA, APK); the TV shell follows.

## Switch

- Settings > Interface > "New interface", a switch.
- Stored in device storage (`createGlobalStorage()`, key `newInterface`), not in the per-account namespace: the profile picker has to render before any account is chosen, and a profile switch must not flip the interface.
- Default on for web, PWA and APK since 2026-12-24 (a new browser used to open on the old interface); a device that stored a choice keeps it. `newInterfaceActive()` in `src/lib/newui/active.ts` is the single check.
- Tizen: the new interface will be forced and the switch hidden. In this slice the TV shell does not exist yet, so Tizen keeps the current interface and the switch is already hidden there; forcing is one line in `newInterfaceActive()` once the TV shell lands.

## Structure

- `src/routes/(app)/+layout.svelte` keeps all its logic (player area, queue, watch party, notifications, keybinds). Its markup is split in two snippets: the content (`<main>` with the player and `children`) and the chrome. With the switch off the chrome is today's `nav.left` / `nav.top` / `nav.bottom`. With it on the chrome is `src/lib/newui/Shell.svelte`, which receives the content snippet.
- No data fetching or player code is duplicated: the new feed and pages call the same `getFeed`, `getSubscriptions`, stores and `Player`.
- Routes are shared. With the switch on, each page renders its new view through `src/lib/newui/Lazy.svelte` (a dynamic `import()` of `src/lib/newui/pages/*`, skipped in the Tizen build) and keeps its data loading, stores and player; with it off the old markup is untouched. Pages ported to stock shadcn-svelte: feed, search (results and the empty search page), channel, playlists, playlist, history, watch. Also ported: settings (a page at `/settings`: a section list on a phone, vertical Tabs from 48rem; each section is `src/lib/newui/settings/<Name>Section.svelte`, mapped in `settings/sections.ts`, over the same stores as the old dialog, which is not mounted with the switch on), both sign-in pages (`AddProfile`, `InvidiousLogin`), toasts (stock Sonner, below), and notifications, queue and watch party as Sheets opened from `HeaderTools` (desktop header) or the avatar menu (phone). Still BeerCSS inside the new shell: the legacy pages not listed above, the player's own caption dialog.

## Look: stock shadcn-svelte

The visuals are stock shadcn-svelte (v1.8, preset vega, base colour neutral, Tailwind v4, `@lucide/svelte`, bits-ui), the same as `Nido/packages/web`. Components are generated into `src/lib/newui/ui/` with the CLI (`components.json`, alias `#lib/newui`) and are excluded from eslint and prettier. Pieces used: Sidebar (collapsible to icons), Button, Avatar, Badge, Card, Checkbox, Collapsible, Command, Dialog, DropdownMenu, Field, Input, InputOTP, Popover, Progress, ScrollArea, Select, Separator, Sheet, Skeleton, Spinner, Tabs, Toggle, ToggleGroup, Tooltip. App code (`Shell`, `NewFeed`, `VideoCard`, `ProfileMenu`, `ProfilePicker`, `PinDialog`, `AddProfile`, `ProfileAvatar`) only composes them.

Layout: below 768 CSS px a top bar and a bottom nav; from there a Sidebar (open from 80rem, icons below) and a header with search and the avatar menu. Every item grid (`ItemGrid.svelte`: feed, search, channel, playlist, history) is 1, 2, 3, 4 and 6 columns at the default `sm`, `lg`, `xl` and `2xl` breakpoints (40, 64, 80, 96 rem). Breakpoints are in rem, so 200% text falls back to the narrower layout. `ItemGrid` also carries the bulk actions of the old interface (Select toggle with Checkbox on each card: add to playlist, hide videos, hide channels, remove from history). Search is a stock Command: the header field opens it as a dialog, phones reach it on the Search tab.

Toasts: the app's `addToast` (`components/Toast.svelte`) sends to Sonner (`newui/toast.ts`, loaded on demand, never in Tizen) with the switch on and to the BeerCSS toaster with it off. `ui/sonner/sonner.svelte` reads light/dark from `<body class=dark>` instead of mode-watcher, uses `--popover*` directly (Tailwind's `@theme inline` emits no `--color-*` variables), and carries `fill-none!` on its icons because BeerCSS fills every svg.

Deviations from stock, both in `tailwind.css` / `ui/button/button.svelte`:

- `--background`, `--primary`, `--secondary` are named `--sc-*`, because BeerCSS defines the same names on `<body>`.
- `bg-clip-padding` is removed from the Button base classes: BeerCSS's `[class*=-padding]{padding:...!important}` matches it and forces 1rem padding. Re-apply both after `shadcn-svelte add -o button`.

## Isolation from the old UI

Approach: load-time separation plus a scoped reset.

- Tailwind is imported only by `Shell.svelte`, which the layout loads with a dynamic `import()` when the switch is on (same for `NewFeed` and `AddProfile`). With the switch off no Tailwind CSS is downloaded (it lives in the `Shell.*.css` chunk). Turning the switch off reloads the page.
- `@import "tailwindcss" source(none); @source "./";` limits class scanning to `src/lib/newui`.
- With the switch on both systems share a page. Tailwind is layered, BeerCSS is not, so BeerCSS would win. An unlayered rule in `tailwind.css` (`all: revert-layer` on every `[data-slot]` element and descendants, with `:not(#beer)` for specificity) rolls shadcn components, and their `::before`/`::after`, back to Tailwind alone (BeerCSS draws its state layer on `button::after`, which otherwise paints a giant shape). Inside the `.beer-content` wrapper (legacy pages) only components nested there are reset.
- Every new view's root element carries a `data-slot` attribute (`data-slot="search"`, ...): it is what makes the reset above reach the view's own markup inside `.beer-content`. Without it BeerCSS restyles the buttons and headings.
- Chrome uses `div role="navigation"`, not `<nav>`/`<header>`, because BeerCSS styles those elements with `!important`.
- Tizen: `import.meta.env.TIZEN_BUILD` removes the dynamic imports and the Tailwind plugin is not added, so the TV bundle is unchanged.

## TV spike: Tailwind v4 on Chromium 69 (Tizen 5.5)

Method: Chromium 69.0.3497.0 (headless, CLI screenshots) renders a static DOM snapshot of the new feed, styled with the built `Shell.*.css` (88 KB), in three variants: raw; lightningcss with `chrome 69` targets; `@csstools/postcss-cascade-layers` then lightningcss.

Findings:

- Raw and lightningcss-only render identically and fully unstyled: Chromium 69 has no `@layer`, and lightningcss does not remove layers. (lightningcss does lower `oklch()`.)
- Flattening layers is the first necessary step. With it, Chromium 69 renders the sidebar, header and avatars styled; the feed region stays blank, because the grid hangs on container queries (Chromium 105).
- Still present after lowering: about 85 `color-mix()` (111), 70 `@property` (85, only affects defaults of `--tw-*`, which must then be set by hand), `gap` on flex (84), `inset` (87), `aspect-ratio` (88), `:is()`/`:where()` (88), logical properties (87). The Tizen pipeline (`scripts/tizenBundle.mjs`) already handles part of this for the BeerCSS UI.

Options:

1. Downlevel v4 output at build: flatten layers, lightningcss, inject `--tw-*` initial values, replace container queries with media queries on the TV (fixed viewport), polyfill gap/inset/aspect-ratio. Keeps one stock component set, but needs a bespoke post-processing chain that must be re-verified on a real TV after every shadcn or Tailwind update.
2. shadcn-svelte legacy on Tailwind v3: v3 emits no layers, no `@property`, no oklch, so far less lowering is needed (still `gap`, `inset`, `:is`). The legacy registry is unmaintained and diverges from the Tailwind v4 components used on the other platforms, so web and TV would carry two component trees.
3. TV-only shell: a small hand-built TV layout (large focusable tiles, remote navigation) on its own CSS, sharing only the logic. A TV UI needs focus handling that shadcn does not offer anyway.

Recommendation: option 3 for the TV, with stock shadcn-svelte on web, PWA and APK. A TV screen is a fixed 1920x1080 viewport with D-pad focus, so responsive Sidebar, dialogs and dropdowns add nothing, and option 1's chain is the costliest to keep working. Reuse `profiles/`, PIN logic and the feed data layer, and reuse the existing Tizen lowering pipeline for its CSS. If the owner insists on shadcn visuals on the TV, option 1 is the way, starting with layer flattening, which a 15-line postcss step does; it has been shown to work.

The TV shell itself is not built. The spike renders are scratch and not committed.

Three findings from a real synced account, two of them consequences of sharing the page with BeerCSS, found against a real synced account:

- BeerCSS sets `color` on `<body>` from the account theme, and that palette can disagree with the light/dark class (light grey text on the light shadcn theme). Anything that inherits its colour rendered washed out. `Shell` therefore sets `text-foreground` on its root and on the content wrapper.
- BeerCSS has an unlayered `* { padding: 0 }`. A Tailwind utility on an element that is not inside a `data-slot` (the wrappers in `ContentArea`, which cannot carry one because the revert would reach the legacy player) loses to it unless it is `!important` (`@4xl:p-4!`).
- Channel avatars (a third change, not an isolation matter): the subscription list has names only. `channels.ts` reads the avatar cache that channel and watch visits fill (`associateAvatar`), nothing is fetched in the background, and a channel without a cached avatar keeps its letter. `ChannelAvatar` takes a `channelId`.

## Multi-user

A profile is a Materialious account remembered on this device. What exists already (`src/lib/profiles/`, `src/lib/auth.ts`):

- **Session storage.** There is no cookie on the API path the app uses. Each sign-in mints a server-side session row (`src/lib/server/session.ts`, sliding TTL) and the client keeps the opaque bearer token plus the account's master key in device storage, in three "live" keys. A profile that is not active has the same three values in its own slot (`<profileId>:...`). Quick connect and every sign-in create their own session row, so two devices, or two profiles, never share a token and signing out of one does not touch the other.
- **Swapping without a password.** `switchProfile()` copies the outgoing credentials to their slot, loads the incoming slot into the live keys and reloads. No password, no server call.
- **No server change is needed.** The tokens already are device-bound per profile; a separate refresh-token scheme would add a second long-lived secret for no gain.

Added by the new interface:

- **Picker.** A dialog with tiles (avatar initial, name), plus Guest and Add. Shown at launch when two or more profiles exist or the active one has a PIN, once per browser session (`sessionStorage`), so the reload that finishes a switch does not show it again. On the TV it has no timeout.
- **You (phone).** The last item of the bottom nav is the page `/you`: profile, history, playlists, then notifications, queue, TV, watch party and settings.
- **Menus on a phone** rise from the bottom edge (`tailwind.css`, one rule for every dropdown). Their rows ignore the first 350 ms: the tap that opened the menu ends over one of them.
- **Shorts.** Like, comments, Share and the video menu stand in a column over the clip (`ShortsActions.svelte`); captions stay above it.
- **Switcher.** The avatar in the top bar opens a dropdown menu: profiles, Add profile, Settings, Sign out.
- **Add profile.** Reuses the existing add-account flow (`addAccount()` reserves an id and reloads onto the sign-in page, which finishes by loading the new slot): the new device shows a code and a signed-in device approves it (Settings > Account > Quick connect), or username and password. With the new interface on, the sign-in page shows a Code / Password tab card (`AddProfile`). The quick-connect receiver path is fixed to save into the reserved profile instead of overwriting the account in use.
- **Guest.** A pseudo profile with id `guest`, never listed in the registry: switching to it saves the outgoing credentials, loads an empty slot (all live keys cleared) and reloads. Guest has no history, subscriptions or playlists; the home page is trending.
- **PIN (optional, per profile).** A 4-digit PIN stored in device storage as PBKDF2-SHA256 (random salt, 100 000 iterations). It is a lock for the family tablet, not security: whoever can read the device storage can switch the profile themselves. The PIN dialog (InputOTP) says so in one line. Verified before a switch or at launch; three wrong tries add a 30 s wait. Removing a profile removes its PIN. Pure logic in `src/lib/newui/pin.ts`, with tests.
- **Reload on switch.** A switch reloads the page. The persisted stores (`persist(..., createStorage(), key)`) are created at import time and cannot be re-pointed at another key set; making them re-pointable touches about 100 stores and the player. The cost is a few seconds on the TV and well under one on phone and desktop. A warm switch is a later optimisation, not part of this slice.

## Renders

`node scripts/newuiShots.mjs --base http://127.0.0.1:5197 --out ../design/shots/new-ui` renders the pages with a mocked Invidious API (phone 412, desktop 1280 and 1600; dark and light; 100% and 200% text through Chromium's real default font size, which also moves rem media queries). It needs `vite dev` started WITHOUT the `PUBLIC_*` backend variables, so no request leaves for a real instance, and `playwright-core` (path in `PLAYWRIGHT_CORE`).
