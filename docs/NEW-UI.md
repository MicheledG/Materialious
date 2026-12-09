# New interface (experimental)

Spec: `design/proposals/new-ui-phone-web` and `design/proposals/new-ui-tv`, variant A. This note decides how it is built. The first slice is phone, tablet and desktop (web, PWA, APK); the TV shell follows.

## Switch

- Settings > Interface > "New interface (experimental)", a switch.
- Stored in device storage (`createGlobalStorage()`, key `newInterface`), not in the per-account namespace: the profile picker has to render before any account is chosen, and a profile switch must not flip the interface.
- Default off on web, PWA and APK. `newInterfaceActive()` in `src/lib/newui/active.ts` is the single check.
- Tizen: the new interface will be forced and the switch hidden. In this slice the TV shell does not exist yet, so Tizen keeps the current interface and the switch is already hidden there; forcing is one line in `newInterfaceActive()` once the TV shell lands.

## Structure

- `src/routes/(app)/+layout.svelte` keeps all its logic (player area, queue, watch party, notifications, keybinds). Its markup is split in two snippets: the content (`<main>` with the player and `children`) and the chrome. With the switch off the chrome is today's `nav.left` / `nav.top` / `nav.bottom`. With it on the chrome is `src/lib/newui/Shell.svelte`, which receives the content snippet.
- No data fetching or player code is duplicated: the new feed and pages call the same `getFeed`, `getSubscriptions`, stores and `Player`.
- New code lives in `src/lib/newui/` (shell, avatar menu, picker, PIN pad, feed, pure PIN logic). Its CSS is scoped to `.nu` and uses `--nu-*` tokens defined from the proposal (dark and light); text sizes use `rem`, so 200% text works.
- Routes are shared. `/subscriptions` renders the new feed when the switch is on; the other pages (search, playlists, history, channel, watch) render inside the new chrome unchanged for this slice.

## Multi-user

A profile is a Materialious account remembered on this device. What exists already (`src/lib/profiles/`, `src/lib/auth.ts`):

- **Session storage.** There is no cookie on the API path the app uses. Each sign-in mints a server-side session row (`src/lib/server/session.ts`, sliding TTL) and the client keeps the opaque bearer token plus the account's master key in device storage, in three "live" keys. A profile that is not active has the same three values in its own slot (`<profileId>:...`). Quick connect and every sign-in create their own session row, so two devices, or two profiles, never share a token and signing out of one does not touch the other.
- **Swapping without a password.** `switchProfile()` copies the outgoing credentials to their slot, loads the incoming slot into the live keys and reloads. No password, no server call.
- **No server change is needed.** The tokens already are device-bound per profile; a separate refresh-token scheme would add a second long-lived secret for no gain.

Added by the new interface:

- **Picker.** Full-screen tiles (avatar initial, name), plus Guest and Add. Shown at launch when two or more profiles exist or the active one has a PIN, once per browser session (`sessionStorage`), so the reload that finishes a switch does not show it again. On the TV it has no timeout.
- **Switcher.** The avatar in the top bar opens a menu (sheet on phone, popover on desktop): profiles, Add profile, Settings, Sign out.
- **Add profile.** Reuses the existing add-account flow (`addAccount()` reserves an id and reloads onto the sign-in page, which finishes by loading the new slot): the new device shows a code and a signed-in device approves it (Settings > Account > Quick connect), or username and password. The sign-in page is restyled with a Code / Password segmented control when the new interface is on. The quick-connect receiver path is fixed to save into the reserved profile instead of overwriting the account in use.
- **Guest.** A pseudo profile with id `guest`, never listed in the registry: switching to it saves the outgoing credentials, loads an empty slot (all live keys cleared) and reloads. Guest has no history, subscriptions or playlists; the home page is trending.
- **PIN (optional, per profile).** A 4-digit PIN stored in device storage as PBKDF2-SHA256 (random salt, 100 000 iterations). It is a lock for the family tablet, not security: whoever can read the device storage can switch the profile themselves. The UI says so in one line. Verified before a switch or at launch; three wrong tries add a 30 s wait. Removing a profile removes its PIN. Pure logic in `src/lib/newui/pin.ts`, with tests.
- **Reload on switch.** A switch reloads the page. The persisted stores (`persist(..., createStorage(), key)`) are created at import time and cannot be re-pointed at another key set; making them re-pointable touches about 100 stores and the player. The cost is a few seconds on the TV and well under one on phone and desktop. A warm switch is a later optimisation, not part of this slice.
