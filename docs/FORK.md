# The fork

This repository is a personal fork of [Materialious](https://github.com/Materialious/Materialious). `origin/main` follows `upstream/main`; on top of that it carries the CI pipeline, the "Multi-user" work described below, and this document. Application code and upstream workflows are otherwise left untouched.

## What the pipeline does

`.github/workflows/fork-image.yml` runs on three triggers:

- daily at 03:17 UTC, and on demand (`workflow_dispatch`): merge `upstream/main` into `main` and push;
- on every push to `main` that changes something other than Markdown.

The `sync` job is skipped on a push. When it runs and the merge conflicts, it aborts the merge, opens (or comments on) an issue titled "Upstream sync conflict" labelled `ci-failure`, and stops. After a successful sync the same run continues — a push made with `GITHUB_TOKEN` does not trigger other workflows, so the build cannot wait for a new run.

`build-test` builds `materialious/FullDockerfile` for `linux/amd64` and runs `ci/smoke.sh` on it:

- `/api/config` answers 200 and carries a version, and the `forkBuild` identity the workflow baked in;
- without a session every `/api/user/*` route answers 401 and none answers 5xx (the regression that once broke a deployment);
- the front end answers 200;
- a user can register, log in, and read its own settings;
- with the previously published image pulled, a database created by it is upgraded by the candidate and an old session keeps working, never answering 5xx.

`publish` pushes the same image the smoke test ran, tagged `latest`, the `version` from `materialious/package.json`, and `sha-<short sha>`.

If `build-test` or `publish` fails on a scheduled run, an issue labelled `ci-failure` is opened or commented on. Nothing is published in that case, so the deployment keeps running the previous image.

## Which build is running

Every build of this fork says so. The identity is `FORK_BUILD`, in the form `<upstream version>-fork.<short sha> (<UTC build day>)`, for example:

```
1.19.9-fork.ab12cd3 (2026-12-07)
```

Where to read it:

- **Settings → About**, under the upstream version line: a "Fork build: 1.19.9-fork.ab12cd3 (2026-12-07)" entry, on the web, the PWA and the Android app alike. An upstream build shows no such entry.
- **The server**, with `curl`: `curl -s https://<host>/api/config` carries a `"forkBuild"` field next to `"version"`, with the same value. The upstream image answers without it.

The upstream version comes from `materialious/package.json`, so the fork half of the value changes with every build even when upstream has not moved: the short sha is the commit the image or the APK was built from.

How it is set: `vite.config.ts` defines `import.meta.env.FORK_BUILD` (with `FORK_NAME`, "MicheledG fork") at build time. The value is the `FORK_BUILD` environment variable when one is set — the two fork workflows compute it and pass it in, `fork-image.yml` as a Docker build argument for `materialious/FullDockerfile` and `fork-android.yml` through `$GITHUB_ENV` — and otherwise it is computed from `git rev-parse --short=7 HEAD`, the package version and the build day when git is available. With neither, the constant is `undefined` and a build (an upstream checkout, a tarball without `.git`) shows nothing special. The formatting is unit-tested in `materialious/test/fork-build.test.ts`; the value itself is a plain string, so pasting it in a bug report is all a reader needs to find the commit.

## The published image

```
ghcr.io/micheledg/materialious:latest
```

It runs like the image described in [DOCKER-FULL](./DOCKER-FULL.md): SQLite by default on `/materialious-data`, `COOKIE_SECRET` of at least 16 characters, `PUBLIC_INTERNAL_AUTH=true`.

**Watchtower must not touch the container.** The image is loaded on the NAS by hand under the tag
`ghcr.io/micheledg/materialious:latest`, and the registry's `:latest` can be older. Watchtower pulled that
older one every night (18 to 22 December 2026) and undid each deploy. The stack sets
`com.centurylinklabs.watchtower.enable=false` on the service; `/api/config` shows the running build.

## Android app

`.github/workflows/fork-android.yml` builds a signed APK of the standard edition — no Android TV build, no bundle for Play.

- **Run it.** Push a tag such as `android-v1`, from the Actions tab on the workflow, or with `gh workflow run fork-android.yml`. A tag push publishes a GitHub release named after the tag and attaches the APKs to it; a manual run leaves them as the `android-standard-signed` workflow artifact of that run. The version inside the app comes from `versionName` in `materialious/android/app/build.gradle` (`versionCode` must grow with it for an update to install over the previous build), not from the tag. The build identity, `FORK_BUILD` (see "Which build is running"), comes from `materialious/package.json` and the commit the APK was built from, and appears in Settings → About.
- **Where the APKs land.** `materialious-universal-signed.apk` runs on any phone or tablet; `materialious-arm64-v8a-signed.apk` is the smaller build for 64-bit ARM devices. Both are zipaligned, signed with the repository's Android signing key, and printed with their signing certificate by the run's sanity check.
- **Package id.** The app keeps the upstream id `us.materialio.app`. It replaces an earlier build of this fork only: a build installed from the official release or from F-Droid carries the same id and a different signature, so Android refuses to install over it. Uninstall that build first; data in the app is lost with it.
- **First run.** One screen, the server address, already filled in with `https://yt.miro.micheledg.it`: Connect accepts it as it is, and the field can be edited for another deployment. The default is `DEFAULT_MATERIALIOUS_BACKEND` in `materialious/src/lib/forkDefaults.ts`; building with `PUBLIC_DEFAULT_MATERIALIOUS_BACKEND` set replaces it (the variable `build:tizen` bakes in). A switch on the same screen swaps the Materialious backend for an Invidious instance (prefilled with the upstream default), with its own switch for the local video fallback. The web build served by the instance skips the screen, because its own origin is the backend. An instance that answers `401` or `403` is accepted: it exists and wants a sign-in, which is what a gate in front of `/api/v1/*` replies to a bare probe.
- **The session, where there is no cookie.** A deployment can put a gate in front of the instance that answers `/api/v1/*` and `/api/manifest/*` only to a signed-in user. The browser sends its session cookie; the Android app's WebView keeps none, so the app sends `Authorization: Bearer <token>` (and, through its local Node transport, the same token for requests the page does not build itself) — only to the origin of the configured Materialious backend, and only on Android. Where the instance and the backend are different origins nothing changes, and the token is never logged. Without it the video page stayed on its spinner, because the API requests were refused with `401`. The origin rule is in `materialious/src/lib/api/sessionBearer.ts` and `test/android-session-bearer.test.mjs` pins the transport: `authorization` is forwarded to the upstream, the session is attached for the backend's origin alone, and a caller's own header wins.

## Multi-user

Several accounts on one device, each keeping its own session, master key and settings. Built upstream in small steps; this fork carries the registry, the per-profile storage, the switcher, and the "Add account" and "Sign out" flows.

**Done — profile registry.** `materialious/src/lib/profiles/` keeps the list of accounts this device has been signed in to (`id`, label, kind, username, server or Invidious instance, when it was added), and which one is active. A profile is a client-side bundle only: the server knows nothing about profiles and needs no schema change.

- The account already signed in stays **profile #1**. Its credentials remain in the storage keys a single-account install has always used (`rawMasterKey`, `materialiousAuthToken`, `authToken`), so upgrading changes nothing on disk and a single user sees no difference.
- Signing in registers the account, once per server, with the username read from `/api/user/me`, and makes it the active profile. Signing out removes only the account that signed out (profile #1 keeps its row, which is how its sign-in page is reached again); pointing the app at another server does the same and leaves every other profile alone.
- A profile that is not active writes its three credential keys under `<id>`; the active profile's live in the keys above.
- Profiles are deduplicated by server (or Invidious instance) and username, case-insensitively.

**Done — per-profile storage and the switcher.** Settings → Account lists the saved profiles (an avatar, the account's name, the server); tapping one switches to it, and each row has a delete button with an inline confirmation. The account in use is always listed, even before the server has named it. It is the same panel on phone and tablet, because the settings sidebar becomes a horizontal strip there. There is no PIN yet.

- **Namespacing.** `createStorage()` now prefixes every key with `<profileId>:` and profile #1's prefix is empty, so a single-account install keeps the keys it always had. The registry, the active profile and the device settings that must survive a switch (which server, insecure requests, updates, native share, title bar) go through `createGlobalStorage()` instead. `profilesNamespaceKeys` in `stores/storage.ts` lists every namespaced key, and `test/profiles-storage-keys.test.ts` fails when a store is added without it.
- **Switch.** `switchProfile()` in `auth.ts` clears caches, the player, the queued videos and the YouTube.js session, saves the outgoing credentials in its slot, loads the incoming ones into the live keys, sets the namespace, and reloads. The stores are created at import time and cannot be re-pointed, so the reload is what makes the switch atomic. The server session is untouched: no logout, no re-login, no server change.
- **Local database.** `localDb` stays the single instance of the page. `profileDbName()` reserves the name `materialious` for profile #1 and `materialious-<id>` for the others, but the open instance is not yet created per profile, so local subscriptions and favourites are still shared by the profiles on a device.
- **Removal.** Deleting a profile erases its credentials, its namespaced settings and its local database, then reloads. Deleting the profile in use hands the device to the next saved profile that still has credentials, or signs it out.

**Done — adding an account.** "Add account", under the list, signs in to another account without signing out of the one in use; "Sign out" leaves every other profile saved.

- **Add.** `addAccount()` in `auth.ts` reserves a free profile id (never profile #1's), records it as pending in `localStorage`, points the storage namespace at it with `setStorageNamespace()` — as a switch does — and reloads onto the sign-in page. Nothing in the registry changes yet, and the account in use keeps the live keys, so it is never signed out. `allocateProfileId()` in `profiles/pending.ts` is the pure part.
- **Sign-in.** While a sign-in is pending, the login page (password, Invidious password, Invidious token callback) saves the new credentials in the reserved id's slot through `placeSignedInCredential()`, never in the live keys, and then runs `finishAddingAccount()`: the outgoing profile is persisted to its own slot, the new credentials are loaded into the live keys, the namespace is set, and `registerSignedInProfile()` lists the account under the reserved id. `persistActiveCredentials()` therefore still runs in the page reloaded onto the reserved id, which is what keeps the account in use intact when the sign-in is abandoned.
- **Cancel.** The login page shows Cancel while a sign-in is pending, and leaving the page counts as one: `cancelAddingAccount()` deletes the reserved id's credentials and namespaced settings and returns to the settings page the sign-in started from. The previous profile remains active, with its live credentials untouched, and no empty row is left behind.
- **Sign out.** "Sign out" (the same `logout` as the button under the list) ends the active account's session only — profile #1 keeps its row, other profiles keep their credentials and their rows. When another saved profile exists the device switches to it (`loadProfileCredentials()`, then a reload); otherwise it goes to the sign-in page. The server-side `DELETE /api/user/logout` still applies to the account signing out.
- **Switching.** `switchProfile()` saves the outgoing credentials to its own slot and loads the incoming ones into the live keys before reloading, so going back and forth between two accounts never asks for a password twice.

What is left, in the order the design report recommends:

1. a per-profile Dexie instance (legacy name for profile #1) instead of the single shared one;
2. per-profile secure-storage prefixes on Android (`SecureStorage.setKeyPrefix`) — the namespace above already separates the keys the app writes, so this is about the keystore layout;
3. Quick Connect into a new profile instead of overwriting the current account (`addAccount()` already reserves the profile; the receiver would have to save into it);
4. the optional PIN (option B of the report).

### Tests

`npm test` runs the `shared` package's tests and then `node --test test/`. The plain Node runner cannot read TypeScript, so `test/typescript-source.mjs` is loaded with `--import` and resolves `.js`-style relative imports to their `.ts` sources. Modules that are tested must not import `svelte/store`, SvelteKit or the browser: the pure logic lives in `src/lib/profiles/registry.ts`, `src/lib/profiles/credentialKeys.ts` and `src/lib/profiles/pending.ts`, and `src/lib/profiles/store.ts` is the thin layer that talks to storage. `test/profiles-add-account.test.ts` covers the add/sign-out flows as the registry writes they are: id allocation, the list after a successful sign-in, after a cancel, and after a sign-out with another profile left. The same holds for `src/lib/server/mediaTicket.ts` (the tickets' format) and `src/lib/server/castMediaRules.ts` (what a ticket may reach; tested in `test/cast-media-rules.test.ts`, including the SSRF cases). The key and the configured instances live in `castTicketKey.ts`, which reads SvelteKit env; `test/proxy-refactor.test.ts` pins the general proxy's forwarded and response headers, since its helpers now live in `proxyTarget.ts` and are shared. The Android session bearer's origin rule is `src/lib/api/sessionBearer.ts` (store reads stay in `api/invidious/request.ts` and `player/sessionBearer.ts`), and `test/android-session-bearer.test.mjs` runs the real `nodejsAndroid/index.js` in a child process — once from the sources and once from the bundle the app ships — to pin which headers reach the upstream.

## QR links and signing out other devices

Every screen that shows a Quick Connect or phone-link code also shows a QR code, a countdown and replaces the code by itself when it runs out (`src/lib/qr/renewal.ts`: pauses while the page is hidden, backs off 2 s doubling to 60 s on errors, never mints faster than every 10 s). The QR code carries `https://<server>/link?c=<code>&k=<q|p>` and nothing else (`src/lib/qr/linkUrl.ts`): `q` is a Quick Connect sign-in code, `p` the code that links a phone to a TV remote. No key, token or name is in the address; the opening device reads what it needs from the server after it is signed in, so a scanned address is exactly as strong as the code printed beside it (single use, five minutes). The sign-in code of a screen waiting for credentials stays bound to the public key that screen registered with the code, so a scanner cannot swap the receiver.

`/link` (the `(app)/link` page): signed in, it asks once ("Sign in the other device?", with the code to compare) and sends; signed out, a code made by a signed-in device signs this device in, and a code made by a screen waiting for a sign-in sends the person to the sign-in page first and returns to `/link` afterwards (`pendingLink`, per tab).

Opening the address in the native app: the server answers `/.well-known/assetlinks.json` for package `it.micheledg.materialious` with the SHA-256 of the release signing certificate (`src/lib/server/assetLinks.ts`; a debug or locally signed build is not matched). The app declares an `autoVerify` intent filter for host `yt.miro.micheledg.it`, path `/link`. Installed PWA: the manifest has `handle_links: preferred`, which only Chromium on desktop (and recent ChromeOS) honours; Chrome on Android opens the PWA for in-scope links only through its own WebAPK link capturing, which is not controllable from the page, and iOS Safari never hands a link to a home-screen app. A camera that opens the address in a browser tab works everywhere; it is only the automatic hand-off that varies.

"Sign out other devices" (`DELETE /api/user/session/others`) removes every session of the account except the calling one, which covers sessions Quick Connect handed to TVs and phones, and ends their open remote-control streams. The next request of any other device is a 401. There is no device list: sessions store no name or address.

## Titles as their authors wrote them

YouTube translates titles into the language it is asked in, and the player asks in English. Lists are therefore asked in Filipino (`hl=fil`), a language almost no title is translated into, and the fixed phrases of the answer (ages, view counts, the LIVE badge) are turned back into English: `src/lib/api/youtubejs/originalTitles.ts`. A missing age or badge usually means that YouTube changed one of those phrases.

Clients whose lists come from Invidious (the Android app) ask `POST /api/originalTitles` with `{"videoIds": [...]}`, 50 at most, and get `{"titles": {id: title}}`. It needs a session, and leaves out the ids it could not name. The server reads them from a temporary playlist, keeps 20,000 in memory and pauses for a minute after a failure: `src/lib/server/youtube/originalTitles.ts`.

Titles already saved in the watch history stay as they were: the history is encrypted, so the server never sees its ids.

## Tizen TV

The 2019–2021 Samsung QLED range (this one is a QE50Q60T) runs Tizen 5.5 on Chromium 69: no optional chaining, no object spread, no `Array.prototype.flat`, no `Object.fromEntries`, no flex `gap`, no `:is()`. The default build targets current browsers. `npm run build:tizen` produces the same app lowered for that TV, and `materialious/tizen/` packs it as a Samsung web app (`.wgt`).

### Building and packing

```sh
cd materialious
npm install --legacy-peer-deps
npm run build:tizen   # writes build-tizen/ and prints what it lowered
TIZEN_PROFILE=<signing profile> npm run package:tizen
```

`build:tizen` leaves the default build alone: `npm run build` still targets modern browsers and writes `build/`. The two sit side by side, and each restores what the other set aside (`scripts/prepareRoutes.mjs`), so running one after the other needs no cleaning. `PUBLIC_BUILD_WITH_BACKEND=true` keeps its meaning for both, and switches both to the node adapter; a Tizen package needs the static build.

`package:tizen` copies `build-tizen/` into `materialious/tizen/package/` beside `config.xml` and the icon, then calls `tizen package -t wgt --sign "$TIZEN_PROFILE"`. It does not install to a TV (`tizen install` over `sdb`), and it has never run here: there is no signing certificate on this machine.

### The TV interface

On the TV the app does not show the web layout. `src/lib/tv/` is a separate, remote-only interface (`tvUiActive()` is `isTizenTv()`): the root layout redirects to the `/tvapp` route, which renders `TvApp.svelte`; `beforeNavigate` turns every `goto` of the shared player and components into a screen change. It has the profile picker (PIN included), Quick Connect and password sign-in with an on-screen keyboard, Home rows (including a Shorts shelf), Subscriptions (a channel strip above the latest videos), Search, Channel (Home shelves, then Videos, Shorts, Live and Playlists tabs), a Library (History, Watch later, Liked and Playlists), a small Settings, and a leanback Watch screen built on the shared `Player.svelte` (storyboard seek previews, subscribe, Watch later and save to playlist, description and comments panels with sort and replies). Holding OK on a card, or the remote's menu key, opens its actions (Play, Play next, Add to queue, Watch later, Add to playlist, Open channel). Left from any screen enters the rail at that screen's own entry. What is done, partial or missing against the YouTube TV app, and the simulator scenario that proves each row, is in `docs/TV-PARITY.md`. Navigation is `@bbc/tv-lrud-spatial`; Back is `XF86Back` / 10009. The stylesheet is plain CSS for Chromium 69.

Layout on the 1920 x 1080 screen: a row block is 421 px (heading 44, row 357, 16 below) and the card text has fixed heights (title 2 lines of 34 px clamped with `-webkit-line-clamp`, one 30 px meta line) so a longer title or a wider font cannot reach the next row. The hero is 380 px (35%); focus on a lower row slides the page up (`translateY`, in `Home.svelte`) so that row's heading sits at y = 90 and the next row peeks below. Nothing scrolls natively: `scroll.ts` moves a `.tv-vbody` inside a `.tv-vframe` (grids, settings) and a `.tv-row-track` inside a `.tv-row` by `transform`, by the least distance that shows the focused element, and `TvApp.svelte` calls it on every `focusin`. A card's meta line is worded by `format.ts` from the UI locale (`tv.viewCount`, dayjs for the age); the server's own text is used only for an item that has no timestamp.

`node scripts/tvShots.mjs --file build-tizen/index.html --out /tmp/tv-parity` drives it with key presses at 1920 x 1080 against mocked servers and saves the screenshots; `--base <dev server>` runs it against the dev server.

### What the Tizen build does

- **Runs from `file://`.** A package starts on its own `res/www/index.html`, where there is no site root and `/_app/...` would be the filesystem's. So the Tizen build sits beside the default one (`build-tizen/` next to `build/`), references its assets relative to the page (`paths.relative`), and routes on the hash, `index.html#/watch/…` (`router: { type: 'hash' }`; `scripts/tizenSite.mjs` decides both). `src/lib/route.ts` reads the route from the hash where the app's layout decides what to show from `url.pathname`.
- **Its route files.** SvelteKit 3's hash router refuses server-only files in the route tree, and the app's API tree (`src/routes/api/`) is full of them. `scripts/prepareRoutes.mjs --tizen` sets the API tree and `src/routes/+layout.server.ts` aside in `node_modules/.materialious-tizen-routes/` while the build runs, and `scripts/tizenPostBuild.mjs` puts them back when it ends, so one Tizen build leaves the checkout as it found it; `npm run build` also restores them before it reads the tree, for a run that did not reach that point.
- **Its page.** The Tizen build renders the app's `index.html` with every asset reference relative to it (`scripts/tizenBundle.mjs`). The app then lands on `#/` or, with nothing configured, redirects to `#/setup` as on the web.
- **Scripts.** Every script in `build-tizen/` is printed again at the ES2017 grammar Chromium 69 parses (`scripts/tizenBundle.mjs`, through the OXC transformer Vite 8 ships). Vite's own output target stays modern: SvelteKit writes its pages without running Vite's HTML hooks, so plugin-legacy cannot put a second, non-module copy of the app in them — the TV loads the ES module chunks, which is why they have to be lowered.
- **Helpers.** The lowering replaces object spread, class fields and async generators with calls to Babel's runtime helpers; they are written once to `build-tizen/babel-helpers.js`, which the page loads first. OXC's own mode would import `@oxc-project/runtime`, a package this one does not have.
- **APIs.** `scripts/tizenPolyfills.mjs` defines the methods the bundle calls that Chromium 69 lacks: `Object.fromEntries`, `Object.hasOwn`, `Promise.allSettled` / `Promise.any`, `AbortSignal.timeout`, `queueMicrotask`, `structuredClone` (JSON values, which is what the app clones), `String.prototype.replaceAll` and `Array.prototype.at`. Each definition is skipped where the browser has it. `crypto.randomUUID` (Chrome 92) is reached through `src/lib/uuid.ts`, which falls back to `crypto.getRandomValues`.
- **Stylesheets.** `scripts/tizenBundle.mjs` rewrites what has an equivalent in 69 — `inset` to `top`/`right`/`bottom`/`left`, `clamp()` to `calc(min(max(…)))`, `color-mix()` of plain colours to that colour, `:is()` / `:where()` to one of their items, `:not(:is(a, b))` to `:not(a):not(b)`, `:focus-visible` to `:focus`.
- **Remote keys.** A packaged app receives the remote's media keys only once the page asks for them: `src/lib/tizen/keys.ts` calls `tizen.tvinputdevice.registerKey()` for `MediaPlayPause`, `MediaPlay`, `MediaPause`, `MediaStop`, `MediaFastForward` and `MediaRewind` when the TV player opens. Arrows, Enter and Back work regardless.

- **Classic script, not modules.** Chromium 69 loads no ES module from `file://` (`<script type=module>` and `import()` both fail; an XMLHttpRequest of the same file succeeds), so the build is one bundle (`bundleStrategy: 'single'`) that `scripts/tizenClassic.mjs` rebuilds as an IIFE loaded by `<script src>`, with the public environment inlined in the page. Embedded WebAssembly (libsodium) is rewritten to 1.0 with binaryen: no bulk-memory, sign-extension or saturating-conversion instructions.
- **Baked instance.** `tizen/tizen.env` (public values only) is read by `build:tizen`: `PUBLIC_DEFAULT_INVIDIOUS_INSTANCE` and `PUBLIC_DEFAULT_MATERIALIOUS_BACKEND` make the app open on that instance's sign-in. A variable set in the shell wins.
- **Sign-in with no typing.** A `file://` page shows its own quick-connect code (`POST /api/user/quickConnect/pair`, no captcha, strictest rate limit); on a signed-in device, Settings, Account, Quick connect, type the code and press Connect. The route and the cross-origin allowance for `/api/config`, `/api/captcha` and `/api/user/*` are server changes: redeploy the image.
- **Layout.** `:has(>main)` becomes the class `tz-has-main`, set by `src/lib/tizen/hasMain.ts`; selector lists with `:not(a, b)` or another `:has()` are rewritten so Chromium 69 does not drop the rule; logical properties become physical ones.
- **Diagnostics.** `TIZEN_DEBUG_BEACON=1 npm run build:tizen` adds `beacon.js`, which reports errors, rejections, failed fetches, the screen text and style probes to `node scripts/tizenBeaconListener.mjs` (LAN only, `/tmp/tizen-console.log`). Off by default. Since round 19 it also carries `startup` lines (the start-up marks and the media events of a video's first 30 seconds), `skips` lines (every seek with where from and to, Shaka gap jumps and stalls, SponsorBlock skips, a late saved position) and `resume` lines (a return to the app and what Home and Subscriptions did about it).

`node scripts/tizenCompatibility.mjs build-tizen` lists what is left, in files and counts.

### What the build still cannot do

- **Flex `gap`.** Chromium 69 ignores it and there is no equivalent: children of a flex row are packed together. beercss and the TV control bar both use it.
- **`:has()`.** 33 selectors in beercss and the app's title bar are dropped whole on the TV.
- **Logical properties** (`inline-size`, `padding-inline`, …): 363 declarations are dropped and the element keeps the value of the rule before.
- **`aspect-ratio`** (10 declarations), individual `transform` properties (5), `backdrop-filter`, `text-wrap: balance`: dropped; layout falls back to what each element has.
- **`String.prototype.matchAll`** (one use, in marked's sanitizer) and the **`Intl`** constructors after 69 (`RelativeTimeFormat`, `ListFormat`, `Locale`, `DisplayNames`; five uses in all) are not defined either.
- **`navigator.share` and `navigator.clipboard`** (Capacitor's plugins) throw where they cannot act; nothing the TV path needs calls them.
- **Service worker.** The browser builds (static and node) register one; a package starts from `file://`, where it cannot register. It still ships in `build-tizen/` and fails silently.
- **PWA manifest.** Also shipped, though a Tizen app is installed from its `config.xml`.
- **`/api/config`.** The page's fetch of it cannot answer from `file://`; the app reads that as "no fork backend" and goes on with the instance configured on the TV.

### Simulating the TV

A Chromium 69.0.3497.0 snapshot (revision 576753, from the Chromium snapshot bucket) is the closest thing to the TV's engine that runs on a workstation. Driven over CDP at 1920x1080, with a Tizen user agent and `--allow-file-access-from-files`, it loads `build-tizen/index.html` from `file://` as the TV does. It plays VP9, VP8 and Opus and has no H.264, AAC, AV1 or HEVC; MediaSource and EME exist. Remote keys are sent as key events, Back as keyCode 10009.

- **TV mode.** The platform stays `web`; `isTizenTv()` (user agent) makes `isAndroidTv()` true, which switches on the TV layout, the `/tv/[slug]` watch route and the TV player.
- **Navigation.** Tizen has no native spatial navigation, so `src/lib/tizen/spatial.ts` handles the arrow keys on `window` with `@bbc/tv-lrud-spatial`, and the layout handles Back (10009).
- **Screen.** The outer 5% is kept clear (27 px at the top and bottom, 48 px at the sides) and the root font is 20 px for reading at 3 m.
- **Player script.** YouTube.js builds a script for the signature functions that uses `?.` and `??`; `src/lib/api/youtubejs/lowerScript.ts` rewrites those to ES2017 when the TV fails to parse it.
- **Inline `gap`.** Flex `gap` in a stylesheet is lowered by the build; in a `style=""` attribute it is not, so components put it in their own stylesheet.

#### Running the build in Chromium 69

`node scripts/tizenSim.mjs [--only home,search,channel,library,settings] [--out /tmp/tizen-sim] [--lang it-IT]` loads `build-tizen/index.html` from `file://` in the Chromium 69.0.3497.0 snapshot at `~/.cache/tizen-sim/chromium-69/chrome-linux/chrome` (override with `TIZEN_SIM_CHROMIUM`), headless, 1920 x 1080, device pixel ratio 1, the Tizen 5.5 user agent, and the UI language of `--lang` (Italian by default, as the TV is). It drives the page over the DevTools protocol with remote-style keys (arrows, Enter, Back as `XF86Back` / keyCode 10009), saves a screenshot after every key press (`<scenario>-NNN-<step>.png`) and asserts after each one that the focused element lies whole inside the screen and inside the frame that clips it, and that no two text boxes overlap.

- **Scenarios.** `panels` (captions above the bar, seek preview, subscribe, save, description, comments), `subscriptions`, `tabs` (channel tabs, Shorts, Back order), `cardmenu` (long press, menu key), `memory` (row and screen focus memory, skeletons), `states` (empty and failed search), `profiles` and `library` run beside the rest. `home` walks the first row right past the edge, down to the second row and back; `search` opens Search, types, submits and walks the results; `channel` opens Subscriptions and a channel and walks its grid; `library` opens Playlists, a playlist and History; `settings` walks the settings list down and up; `watch` plays a mocked VP9 clip and walks the controls, the subtitles menu, the seek HUD and the end-of-clip countdown; `metrics` prints font widths. Home has three rows (subscriptions, continue watching, trending) and the scenario walks 1 to 2 to 3 and back, checking that the hero leaves and returns. Under `--lang it-IT` it also fails on any visible English string that the locale files translate. All pass with the build in this branch.
- **Data.** `scripts/tvMock.mjs` (shared with `tvShots.mjs`) answers the API. The page's own backend address (`https://yt.miro.micheledg.it`) is answered by request interception, any other mock host by a local server mapped with `--host-resolver-rules`. A local Dexie database is seeded so that "Continue watching" has a row. No request leaves the machine.
- **Fonts.** The TV resolves every family the stylesheet names to one font whose widths were measured through its inspector (a 28 px sample line is 723 px, the row heading 395 px). Every family is mapped to Ubuntu, which measures 737 and 397, within 2%; `--font "DejaVu Sans"` is a 15% wider stress case. Rectangles of the layout (hero, rows, cards, text boxes) were identical on the TV and in the simulator.
- **Getting the browser.** The snapshot is `chromium-browser-snapshots/Linux_x64/576753/chrome-linux.zip`; unzip it into `~/.cache/tizen-sim/chromium-69/`.
- **What it does not show.** Video (the snapshot has no H.264), the TV's font and its GPU compositing.

#### Seeing the real TV

`TIZEN_DEBUG_BEACON=1 npm run build:tizen` adds, among its reports, a `layout` line: the rectangles of the hero, each row and heading, the focused card, its thumbnail, title and meta, `window.innerWidth/innerHeight`, the device pixel ratio and the root font size, sent whenever focus or scroll moves. Package, install and launch it through Windows (`tizen.bat package -t wgt -s <profile> -- C:\Users\<you>\wgt-stage-tv`, `install -n Materialious.wgt -s <tv>:26101`, `run -p <app id> -s <tv>:26101`; `sdb install` from WSL silently does nothing), with `node scripts/tizenBeaconListener.mjs` running, and read `/tmp/tizen-console.log`. The sdb connection needs the TV on and its developer-mode host address set to this machine.

**The remote inspector works.** `C:\tizen-studio\tools\sdb.exe -s <tv>:26101 shell 0 debug <app id>` (run through `cmd.exe`) launches the app with a DevTools port on the TV, and `node scripts/tizenInspect.mjs <tv>:<port> /tmp/tizen-tv "layout;;key:down;;wire:name"` evaluates in the page, sends keys and prints the layout numbers. `Page.captureScreenshot` never answers on the TV's engine, so `wire` draws the page from the rectangles, colours and text of what is on screen (geometry exact, glyphs approximate). Never send `ok` on a card: that opens a video.

### What was verified, and what was not

The browser and TV SABR path does not yet play on the live instance, and the reason is now known and located in this code.

**Why it failed on the live instance.** The page sent a SABR request's protobuf as base64 **text**, marked `__is_base64_encoded`, and the proxy route decoded it with the standard alphabet only. The live page writes the URL-safe one (`_` and `-` stand for `+` and `/`): captured from `yt.miro.micheledg.it`, the text is 3 464 characters with 50 `_` and 18 `-`. libsodium refuses that text (`invalid input`), so the route threw before it fetched anything, and googlevideo's answer — a 31-byte UMP part, `sabr.malformed_config` — was all the page ever saw. Decoded with the URL-safe alphabet, that same body is a valid `VideoPlaybackAbrRequest` (2 598 bytes, `WEB 2.20261206.00.00`, a 93-byte poToken, formats 140 and 299). The UI's own `sodium.to_base64` in a page hands back a wrapper object rather than a string for a body of this size, which is the most likely origin of the URL-safe text; the client no longer uses it either way.

**What this branch changes.**

- The page sends a protocol body as bytes: a `Blob` the route reads with `arrayBuffer()`, never text. A browser drops the type of a Blob whose part comes from another realm, so the body's media type travels in the proxy's own address (`__bodyType`); the route restores it and removes the parameter before the upstream is asked anything.
- The route reads a body as bytes with a BYOB reader, and decodes base64 text only when the body really arrived as text, choosing the alphabet from the text itself. A body that arrives as bytes is never decoded.
- Autoplay starts after every load, not once per player, and a refused `play()` (`NotAllowedError`) is logged rather than failing silently and never muted.

**Proven, on this machine:** the live instance's own captured body, decoded by the new route, is a valid request (above), and the fixed route accepts that text and forwards the bytes; `test/proxy-rules.test.ts` pins the alphabet rule, the body-type parameter and the body record; the transport still carries the YouTube.js session and its `player`/`next`/`browse` calls through `/api/proxy/`; `npm run check` 0 errors, `npm run eslint` clean, `npm test` 206 passing, `npm run build` and `npm run build:tizen` green.

**Not proven, and why:** three minutes of browser playback. The instance serving the page is the published image, which does not contain these fixes, so the live failure measured here is the old code's. Against this branch's own node build, a SABR POST now reaches googlevideo with the true bytes, and googlevideo answers `403` with an empty body on this workstation's egress, including for requests replayed straight from a browser session and from `curl` — a refusal of this network's own, not of the proxy; the same bodies answer `403` or `sabr.malformed_config` on the live URL once its session has moved on. The proof has to be taken on a deployment of this branch.

**Not verified at all:** the TV (Chromium 69 is checked only by `npm run build:tizen` and `scripts/tizenCompatibility.mjs`), the phone, the NAS backend's egress, and the real nginx gate.

### Why googlevideo answered the live page with `403`

**The cause: the page edited the signed `sparams` list.** `sparams` names the query parameters YouTube's signature covers. `sabrStreamingUrl` added `cpn` to it (`sparams=…,cpn`) before setting `cpn`, so the one thing a SABR request must not do — change what was signed — was done to every request. googlevideo answers a request whose `sparams` no longer matches its signature with a bare `403` and an empty body (`content-type: application/vnd.yt-ump`), which is exactly what the live page saw from its first request on.

Measured on 2026-12-08 from this workstation, one fresh YouTube.js session, one server ABR URL, one poToken, the same body; one thing changed per row:

| the request | answer |
|---|---|
| the page's address: `cpn`, `ump=1`, `sip=1`, `sparams` as signed **+ `,cpn`** | `403`, 0 bytes |
| the same, `sparams` left as signed | `200`, 105 bytes: a SABR directive (video format init, audio format init, media header, media) |
| the signed list reordered | `403` |
| a name appended to `sparams` and given in the query (`+ ,zzz`, `zzz=1`) | `403` |
| `sparams` removed altogether (also drops what the signature covers) | `403` |
| the signed list left alone, `ump=2`, `sip=2`, an extra parameter, `cpn` empty or absent | `200` each |
| the page's address with `content-type: application/octet-stream` instead of `application/x-protobuf` | `403` (the address was the page's) |
| the page's address with googlevideo's own `SabrStream` headers (`x-protobuf`, `accept: application/vnd.yt-ump`) | `403` |
| the page's address with no poToken in the body | `403` |
| the page's address with the JSDOM user agent / `origin`+`referer: https://www.youtube.com` / the session's `X-Youtube-*` and `X-Goog-Visitor-Id` | `403` each |
| the signed list left alone, **no poToken** | `200` |
| the signed list left alone, `content-type: application/octet-stream` | `200` |

So the refusal was the `sparams` edit and nothing else: not the user agent (a JSDOM one in the upstream log is fine), not the origin, not the content type, not missing cookies, and not the poToken (the server's own JSDOM-minted token is accepted; none at all is answered too — with a status-2 stream protection warning that ends media after about a minute, which is why the token is still sent). The Android app never showed this because `nodejsAndroid` forwards the URL it is given unchanged, and the page never builds one there.

**What this branch changes.**

- `sabrStreamingUrl` sets `cpn`, `ump` and `sip` and leaves `sparams` exactly as YouTube signed it (`materialious/src/lib/player/sabr/request.ts`, `test/sabr-request.test.ts`).
- Browser playback is the one path every client uses: the browser PWA and the Tizen app (same code, `file://`, so the same `sabrStreamingUrl`), the Android app (its Node proxy, a bare `videoplayback/.../sabr/1` address), and all through WEB plus SABR. There is no second path to fall back to and nothing to switch on.

**Verified for this change:** the helper from this checkout, against a real server ABR URL from this workstation, answers `200` (the old helper, replayed on the same URL, `403`); the proxy's own consolidation of a target's query (what the `/api/proxy/` route hands to undici) leaves `sparams` as signed — it decides what is in the list by name, never by rewriting it.

**Not verified here:** three minutes of playback on the live instance (the orchestrator runs that), the TV itself, and the phone.

### Why the video stopped after the first seconds

A second fault sat behind the `403`. With the signed list left alone, googlevideo answered `200` and media, and a headless Chromium on this workstation played 6 seconds of a 36-minute video and then stood still: video buffered `[0, 6.56]`, audio buffered to 20 s, the clock at 6.12 with `playbackRate` 0, and 30 s later `[ShakaPlayerAdapter] Request timed out`. The stall watchdog stayed silent because a segment request was in flight the whole time.

**The cause:** `recordProxiedBody` (`materialious/src/lib/player/proxiedFetch.ts`) reads the proxy's answer ahead of its consumer, but only while fewer than four chunks are unread. The SABR adapter reads the record through `proxiedBody` and never takes a chunk from the response's own stream, so the count never fell and reading stopped after about four chunks. An answer of one or two chunks (a directive, an init segment, a 1 MB segment that arrived in large pieces) came through; the next answer, 6.9 MB of four video segments and about 400 chunks, never finished arriving. `test/proxy-rules.test.ts` pins it with a 40-chunk body.

Measured after the fix, same machine, same video: the clock at 229.9 s after 240 s of wall time, buffered `[0, 289]`, 3 dropped frames of 11 498, no toast and no timeout.

| Platform | Engine | SABR | Fetch of googlevideo |
|---|---|---|---|
| Web (PWA, this instance) | YouTube.js (`isYTBackend`: fork build and `isUnrestrictedPlatform`) | yes | `fetchViaProxy` to `/api/proxy/` |
| Android APK | the same: its config comes from the remote backend, `builtWithBackend` is true | yes, by the code path; not run on a phone | `fetchViaProxy` to the on-device Node proxy (`http://localhost:3000/`) |
| Tizen TV | the same, from `file://` | yes; not run on a TV | `fetchViaProxy` to the backend's `/api/proxy/` with the bearer session |

There is no other engine on a fork build: `injectSabr` returns null only for live and post-live manifests, which go straight through Shaka.

- `MATERIALIOUS_DEBUG_UPSTREAM=1` on the server turns on one log line per outbound request (`upstreamFetch`, every proxied request): method, host, path, every header but `cookie`/`authorization` (written `[redacted]`), then the response's status, headers and first 200 bytes. Off unless the variable is `1`, read per request so the deployed container needs only the variable and a restart.
- A failed mint now logs the stage and timings (`challenge`, `vm-init`, `snapshot`, `generate-it`, `minter`, `mint`) rather than the error object; a live mint failed 3.5 s in — the fetch of YouTube's page (`www.google.com` connect) — while the page's player response had succeeded moments before.
- The page's cookie reached no upstream at all (the proxy forwards none), so a SABR request from a signed-in YouTube user in a signed-in Materialious session was anonymous at googlevideo's edge. It is now carried, filtered to a YouTube session's own cookies (`SID`, `SAPISID`, `__Secure-*`, `PREF`, consent), only towards Google's origins. Whether that alone explains the refusal is **not proven**: the live page measured had no YouTube session in its cookie jar.

**Next, if the refusal persists on a deployment of this branch:** read the `[proxy]` line for the refused POST and compare its `ip=` with the `/player` one, then replay the exact URL from the NAS's own egress with `curl`; if that is refused too, the refusal is YouTube's policy for that URL, and the alternatives are in order — the page's session cookies (now carried), a client whose SABR URL needs no attestation (`ANDROID`, which needs no token), or minting the WebPO token in a headless browser beside the server instead of JSDOM.


## Make the package public once

Packages are private by default. After the first successful publish:

1. Open the account's Packages page (Profile → **Packages**), choose `materialious`, then **Package settings**.
2. Under **Danger Zone**, **Change visibility** → **Public**, and confirm.

From then on the deployment can pull `ghcr.io/micheledg/materialious:latest` anonymously, for example with a scheduled `docker compose pull && docker compose up -d`.

## Casting

The player shows a Cast button, next to AirPlay, only where the engine exposes Remote Playback (`HTMLMediaElement.prototype.remote`), and never on Android TV. It uses the browser's own target picker (cast devices on Chromium, the system route on Android WebView); there is no Cast SDK and no receiver app.

A cast receiver fetches the stream itself, without this device's session, so most videos cannot be cast:

- **Castable:** a plain DASH or HLS manifest another device can fetch — the companion manifest (`<companion>/api/manifest/dash/id/<id>`) and Invidious manifests without `?local=true`.
- **Not castable:** YouTube.js/SABR playback (`sabr://`, `googlevideo` media URLs), the Android app's local proxy, and `?local=true` on an instance whose proxy requires auth. Tapping Cast then shows "Cast is unavailable for this video", or, with signed media URLs below, casts it through this server when it is configured.

What the protocol sends is the media element's `src`, not the MediaSource Shaka feeds it: the button points the element at the castable manifest, asks the browser to pick a target, and Shaka takes the element back on the next load. Whether a given target plays DASH is the target's own capability.

The detection rule lives in [`materialious/src/lib/player/cast.ts`](../materialious/src/lib/player/cast.ts) and is unit-tested with the rest of the suite (`node --test test/`).

### Signed media URLs for casting

On an instance with `PUBLIC_REQUIRE_AUTH=true` (the published image), playback goes through `?local=true` and the proxy answers only a session cookie or a bearer token. A cast receiver sends neither, so the server hands out a **signed media URL** instead: a short-lived ticket, minted for a logged-in user, that a device without a session can fetch for a few minutes.

- **Configuration.** Casting needs `PUBLIC_DEFAULT_INVIDIOUS_INSTANCE` and/or `PUBLIC_DEFAULT_COMPANION_INSTANCE`: those origins are the only ones a ticketed fetch may reach. Without one, `POST /api/castTicket` answers 404 and the Cast button reports the video as not castable.
- **Mint.** `POST /api/castTicket` with `{ videoId, instance? }` (logged in, `no-store`) answers `{ ticket, instance }`: a **manifest** ticket naming that video. `instance`, when sent, must equal one of the configured origins word for word. The manifest route mints the media tickets for that video's files itself, so a media ticket never exists outside a manifest this server served.
- **Serve.** `GET /api/castMedia/manifest/<videoId>/<ticket>?u=<manifest>` returns the manifest with its segment `<BaseURL>` elements rewritten to `GET /api/castMedia/media/<videoId>/<ticket>?u=<segment>&o=<instance>`; that route serves one media file. The ticket is in the path, which keeps it out of query strings a receiver may log; `u` is the upstream URL and `o` the instance.
- **A ticket grants one video and one scope**, for **10 minutes**. It is `base64url(json).base64url(HMAC-SHA256)` over the video id, the scope, the minting user and the expiry, signed with a key derived by HKDF from **`COOKIE_SECRET`**; rotating that secret invalidates outstanding tickets along with sessions. A manifest ticket is answered only for that video's manifest endpoint (`/api/manifest/dash/id/<id>`, `/api/manifest/hls_*/id/<id>`); a media ticket only for a file of that video on the named instance.
- **The upstream is never chosen by the client.** `o` must be a configured origin and the target must be on it. Loopback, link-local, private and unique-local addresses are refused even if an operator configures one; redirects are followed (a manifest, or a media request that turns into one) but never off the instance, and headers that identify the caller are not forwarded.
- The route checks the ticket before fetching, passes `Range`, `If-Range`, the ETag and the upstream's size and cache headers back, and serves media with `Cache-Control: private, max-age=60` so a shared cache keeps nothing. Unlike the proxy it has no 10-second timer: the body is bounded by the ticket's expiry.
- Tickets are bearer credentials: no log line contains one, nor a full URL query. Failures log the configured instance host only.

In the player, a video that the directly-fetchable rule rejects on an auth-requiring instance gets a ticketed manifest source: for the current video as it loads, and again when Cast is tapped if a ticket was already held. The receiver fetches the manifest and every segment it names from this server.

Limits: a receiver that asks for a manifest after the ten minutes are gone gets `403`, and nothing renews a ticket mid-cast. A `<BaseURL>` on another host (a CDN) is left as is and fetched by the receiver without a ticket. The Android app's local proxy and the YouTube.js/SABR path are still not castable.

## Playback path

Every client plays through YouTube.js (SABR), from the first frame, with nothing to switch on: the Android app, the browser PWA the backend serves, and the Samsung TV app. `youTubeJsAlways` defaults to on and the YouTube.js engine is chosen wherever a backend can answer for the page (`isUnrestrictedPlatform()`, `materialious/src/lib/backend.ts`).

- **Why the backend is in the way.** YouTube refuses a browser page's cross-origin requests, and answers nothing at all to a `file://` page. So no page talks to YouTube itself: every request the player makes — YouTube.js's `player`/`next`/`browse` calls, the WebPO mint, googlevideo's SABR POSTs — is rewritten to this instance's own routes and sent with the page's session (the cookie on the PWA, `Authorization: Bearer` on the TV; the backend's nginx gate accepts either).
- **What a request becomes** is one rule, `proxiedRequestUrl` in `materialious/src/lib/proxyUrl.ts`: a page with an origin sends `/api/proxy/<percent-encoded target>` and leaves its own origin alone; the TV's `file://` page has no origin, so it sends everything it fetches through the configured backend's `/api/proxy/`. Android keeps its own on-device proxy (`http://localhost:3000/`, target sent bare), unchanged.
- **Who fetches it.** `materialious/src/lib/fetchProxy.ts` is the app's `window.fetch` and holds the route; YouTube.js gets its own `fetch` (`player/backendRouteFetch.ts`), and so does the SABR adapter (`player/proxiedFetch.ts`), since neither goes through `window.fetch`. The SABR adapter reads a proxied stream chunk by chunk from the copies kept as the proxy delivers them: a stream's producer may write each chunk into one buffer it reuses.
- **The proxy itself** (`src/routes/api/proxy/`) streams the upstream body back (UMP media arrives in pieces), keeps the method, headers and body of what it carries (a SABR segment is a `POST` of a small protobuf), and still refuses any target outside its allow-list. The list already covered `www.youtube.com`, `youtubei.googleapis.com`, `*.googlevideo.com` and `*.ytimg.com`; `www.google.com` is added for the BotGuard challenge a page mints its token with.
- **The token.** The backend mints the playback token (`/api/poToken`, JSDOM + BotGuard, bound to the video id) and the page falls back to its own BotGuard VM (`materialious/src/lib/web/youtube/browserMinter.ts`, as LuanRT's `yt-sabr-shaka-demo` does: WAA `Create`, `GenerateIT`, both through the proxy) only when the backend cannot mint (`mintSelection.ts`). The Tizen, Android and Electron apps keep their own mint. `localStorage.poTokenMinter` set to `browser` or `server` pins one minter, for measuring. See "Playback token: what was measured".
- **After a reload** the SABR session forgets the old playback's cookie and contexts (`player/sabr/reloadState.ts`): the reference player does, googlevideo's adapter does not.
- **Invidious stays for what it is good at**: feeds, subscriptions, sign-in, history, comments, and its DASH/muxed streams as the automatic safety net — a video Invidious answers and YouTube.js does not still plays, and after a `403` on DASH the muxed 360p stream is played (YouTube limits Invidious DASH streams to about 1 MiB per URL). Neither is announced in the interface.

### The TV's cross-origin allowance

The Tizen app runs from `file://`, so its requests to the backend have the origin `null` (a TV that sends `Origin: file://` is answered as well, and its header is echoed back) and no cookie there. `src/hooks.server.ts` answers exactly two routes for it — `/api/proxy` and `/api/poToken` — and answers its preflight, reflecting the request headers that are on the allow-list or start with `x-goog-` or `x-youtube-`. The app never sends credentials to the backend from `file://` (`credentials: 'omit'`), and the proxy never forwards the session bearer to a YouTube or Google origin. **Nothing else is opened**: `/api/user/*`, `/api/config`, the pages themselves answer no cross-origin request, and no other origin is answered.

A `file://` page is not only this app, so the allowance is the TV's build, not a general one. A TV build served over HTTP instead needs its origin named in `PUBLIC_TIZEN_ORIGIN` (comma-separated, exact origins); those are echoed back and `Vary: Origin` is sent. The rules are pure (`materialious/src/lib/server/corsPolicy.ts`) and tested in `materialious/test/proxy-rules.test.ts`.

### What was verified, and what was not

Verified on this machine, in headless Chromium against the node build of this branch (`PUBLIC_BUILD_WITH_BACKEND=true`, `PUBLIC_REQUIRE_AUTH=false`, no Invidious on the YouTube.js path): a watch page of a public video longer than five minutes starts through YouTube.js/SABR, through `/api/proxy/`, and plays — the measured timeline is in the change's report. `npm run check`, `npm run eslint`, `npm test` and `npm run build` are clean.

Failures seen on the live site after the first deploy, with what was found of each:

- **`Cannot read properties of undefined (reading 'forEach')`, after the watch page's first `next`.** A `LockupView` in that response sometimes carries no `content_image.overlays` (or a bottom overlay with no `badges`), and the reader iterated it unconditionally; it was read while the page was parsed, between its two `next` requests, so the page request failed before the playback request was made. Fixed: every such read goes through `materialious/src/lib/api/youtubejs/lockup.ts` (`recommendationsOf`, `overlaysOf`, `badgesOf`), a missing array is no cards and no duration rather than an exception, and `getVideoYTjs` reports its two stages separately so the log says which one failed. Tested in `materialious/test/youtube-lockup.test.ts`.
- **`/api/poToken/` is not the route.** SvelteKit answers the trailing slash with a `308` to `/api/poToken`, which a `POST` costs a round trip on (and cannot be made to follow by a page refresh). The token is still minted, so this was not what stopped playback. The route is now named once, `materialious/src/lib/web/youtube/poTokenRoute.ts`, without the slash, and `materialious/test/po-token-route.test.ts` keeps it that way.
- **`https://svelte.dev/e/kit/route_param_missing`, and its origin — open.** `resolve()` with a param-less route object throws exactly this (`resolve_params_missing` when it is given no params at all, `route_param_missing` for an empty or undefined value). Every `resolve()` in the app passes a value that is not empty, so the exception is not raised by one that can be found by reading; it was not reproduced on this workstation, where none of the client-side navigation a watch page does takes it there. It is logged by the page, not by the player, and nothing in the app handles `resolve()`'s throw.

### Playback token: what was measured

2026-12-09, from this workstation, against the live YouTube, one real `/player` response per probe and then the SABR conversation a player has (context update, second request, media), reading `STREAM_PROTECTION_STATUS` (1 accepted, 2 pending: media for about a minute, then nothing):

| Token | Conversations (6 `/player` sessions) | Status |
|---|---|---|
| backend mint (JSDOM), bound to the video id, process zone Rome, New York or Tokyo | 13 | 1 every time |
| backend mint, process zone **UTC** (a container's default) | 2 | **2** both times (token of 93 bytes, against 89) |
| page BotGuard (real Chromium, origin `youtube.com` or another), bound to the video id | 6 | 2 every time |
| any mint bound to the visitor data (8), or no token (5) | 13 | 2 |

- **The cause of the pending sessions on the live instance is most likely the container's time zone.** BotGuard reads the process's zone; a NAS container runs in UTC (the `youtube` stack sets no `TZ`) and the token it mints is left pending. `mintTimeZone` (`shared/src/browserRuntime.ts`) now mints under `Europe/Rome` while the process is in UTC (`PO_TOKEN_TIME_ZONE` names another zone, `none` switches it off). Unverified on the NAS itself.
- **Through the real page** (this branch's build, a server process in UTC, headless Chromium, 85 s of a five-minute video): with the zone fix, the first token was accepted (status 1) and playback passed 60 s; with `PO_TOKEN_TIME_ZONE=none` the first token was pending (status 2) and only the refreshed one was accepted (status 1, playback passed 60 s). With the zone fix off the pending first token is the live failure's start; why the refresh was accepted here and not on the live instance is not known. With `localStorage.poTokenMinter=browser` both tokens stayed at status 2 and playback stopped at 65 s.
- The reference's in-browser mint is not better here: a token from the page's own VM was left pending in every session where the backend's was accepted, with a user agent that matched, `navigator.webdriver` off and the SABR request's user agent either way. A real desktop browser was not tried. A page minting through this instance's proxy needs BotGuard's `Create` and `GenerateIT` sent under the page's own origin and user agent (`upstreamRequestHeaders`); under `www.youtube.com` as origin `GenerateIT` answers a null integrity token.
- A page that is held at status 2 plays about 65 s and then sits at `readyState` 4 with nothing buffered ahead; refreshing the token every 15 s and rebuilding the session do not change it.

Not verified here: playback on the TV itself (Chromium 69 is checked only for syntax and APIs by `npm run build:tizen` and `scripts/tizenCompatibility.mjs`, and Shaka's media path on a Tizen 5.5 stack cannot be run here), on the phone, on the NAS backend's egress, or behind the real nginx gate (the local run has no gate and no session).
