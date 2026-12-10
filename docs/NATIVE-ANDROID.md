# Native Android app: architecture plan

Status: proposal, 2026-12-10. No application code exists yet. The owner has already decided the shape; this note decides how it is built and in what order.

## Decided (not reopened here)

- The Android app becomes a native app: Kotlin, Jetpack Compose, Material 3 Expressive, stock Material components only, no custom components.
- The web app and the PWA keep the SvelteKit code (new interface on stock shadcn-svelte, see [NEW-UI](./NEW-UI.md)).
- The Capacitor APK (`us.materialio.app`, built by `.github/workflows/fork-android.yml`) stays shipped until the native app reaches parity.
- Multi-user from day one: profiles are Materialious accounts on the device, a picker, switching without a password, an optional device PIN, Guest, and adding an account by Quick Connect code or password.

## What was read

Fork docs ([FORK](./FORK.md), [NEW-UI](./NEW-UI.md)); `materialious/src/routes/api/*` and `src/lib/api/{backend,invidious}`; `src/lib/player/**` including `sabr/*`; `src/lib/profiles/*`; `materialious/android/` and the Android workflow; `nassino/stacks/youtube/{docker-compose.yml,gate.conf}`; the sibling `invidious-companion` checkout; OhMyShift's `android/` (the owner's current native Android conventions, which follow SingleMall's). Online: LibreTube, NewPipe issue 12248, yt-dlp PO token guide (links in "Evidence").

Not done, on purpose: no live YouTube load, no call to the NAS or TV. Statements about what plays today come from `FORK.md`'s own measurements (2026-12-09) and are marked as such.

## Facts the design rests on

### The backend contract

The Materialious server is a plain JSON API; everything a native client needs exists already.

| Need | Route | Notes |
|---|---|---|
| Server identity | `GET /api/config` | `backend: "materialious"`, `version`, `forkBuild`, `internalAuth`, `requireAuth`, `registrationAllowed`. The first-run probe. |
| Salts | `GET /api/user/<name>/public` | `passwordSalt`, `decryptionKeySalt`. |
| Sign in | `POST /api/user/login` | Body `{username, passwordHash, captchaPayload, twoFactorToken?}`. Returns `{token, masterKeyCipher, masterKeyNonce}`. Error `two_factor_required` asks for a code. The token is an opaque bearer, sent as `Authorization: Bearer`. |
| Who am I | `GET /api/user/me` | Username and the key material. |
| Session for another device | `POST /api/user/session` | Used by Quick Connect; one session row per device, so signing out of one never ends another. |
| Sign out | `DELETE /api/user/logout` | |
| Quick Connect, receiving side | `POST /api/user/quickConnect`, `.../<code>/receiver`, `GET .../<code>`, `GET .../<code>/credentials`; pairing `POST .../pair` | The receiver registers an X25519 public key; the signed-in device sends `crypto_box_seal({token, masterKey, username})`. A device with a keyboard types the code of a device that shows one. |
| Synced settings | `GET/POST/DELETE /api/user/keyValue/<key>` | Value encrypted with the master key; the allowed keys are `persistedStoreKeys` in `src/lib/externalSettings/settings.ts` (about 60: theme, player defaults, SponsorBlock, DeArrow, the Invidious link, ...). |
| Subscriptions (Materialious-owned) | `GET /api/user/subscriptions`, `PATCH .../<hash>` | Channel id and name encrypted; the row key is `BLAKE2b(channelId, key=masterKey)`. |
| History, playlists | `/api/user/history`, `/api/user/playlists/*` | Same encrypted-field scheme. |
| Invidious link | `POST /api/invidious/login`, then the link lives in keyValue | The server logs in to Invidious on the user's behalf. |
| Playback token | `POST /api/poToken` `{requestKey, contextData: <videoId>, forceRefresh}` | JSDOM + BotGuard mint, bound to the video id. Needs a session when `requireAuth`. |
| General proxy | `/api/proxy/<percent-encoded target>` | Allow-list: `www.youtube.com`, `youtubei.googleapis.com`, `*.googlevideo.com`, `*.ytimg.com`, `www.google.com`. Keeps method, headers, body; streams the answer. |

The session rule on the household instance: the nginx gate (`gate.conf`) answers `/api/v1/*` and `/api/manifest/*` only to a valid Materialious session, checked by calling `GET /api/user/isLoggedIn` with the cookie or the `Authorization` header. Thumbnails (`/vi/`, `/ggpht/`, `/sb/`) are public; `/companion/` is open but its key-protected routes answer 401. The Capacitor app already sends `Authorization: Bearer` for exactly this reason; a native client does the same, and only to the backend's own origin (rule in `src/lib/api/sessionBearer.ts`).

### The cryptography is libsodium, with fixed parameters

A native client must reproduce, byte for byte:

- login hash: `crypto_pwhash` (Argon2id) 32 bytes, **`OPSLIMIT_SENSITIVE` / `MEMLIMIT_SENSITIVE`** (4 passes, **1 GiB**), the account's `passwordSalt` (`src/lib/workers/derivePassword.ts`);
- decryption key: `crypto_pwhash` 32 bytes, `OPSLIMIT_INTERACTIVE` / `MEMLIMIT_INTERACTIVE` (2 passes, 64 MiB), `decryptionKeySalt`;
- master key: `crypto_secretbox` (XSalsa20-Poly1305) opened with the decryption key; every keyValue, history and subscription field is `crypto_secretbox_easy` under the master key with a random nonce;
- Quick Connect: `crypto_box_seal` / `crypto_box_seal_open`; subscription row key: `crypto_generichash` keyed.

Two consequences. First, the native client needs libsodium itself (Tink has no XSalsa20 secretbox or sealed box): Lazysodium-android (bundles libsodium; Argon2id and secretbox, box seal are in the standard build). Second, the 1 GiB Argon2 pass on a phone is a real risk: it can fail on a low-RAM device and takes seconds. Quick Connect avoids it (no password derivation on the new device), which is one more reason for it to be a first-class path, not a fallback. The parameters cannot change without a server migration, so the plan is to measure on the household phones in M1 and keep password sign-in if it passes.

### How playback works today

- The web/Capacitor/Tizen player is Shaka + `googlevideo`'s `SabrStreamingAdapter` (`src/lib/player/sabr/*`, `ShakaPlayerAdapter.ts` is 920 lines). Metadata (`/player`, `/next`, `/browse`) comes from YouTube.js on the page, every request rewritten through `/api/proxy`. The SABR POSTs to googlevideo (a small protobuf out, UMP parts in) go through the proxy too. The playback PO token is minted by the backend (`/api/poToken`).
- Measured on 2026-12-09 (FORK.md "Playback token"): backend-minted token bound to the video id gives `STREAM_PROTECTION_STATUS` 1 every time, when the process zone is not UTC; UTC gives 2 (media for about a minute, then nothing); a page's own BotGuard gave 2 every time in headless Chromium; a token bound to visitor data, or none, gives 2. The live stack runs `TZ: Europe/Rome` for this.
- Invidious (2.20261114) + companion remain as the safety net: Invidious DASH/muxed streams through `?local=true`, which FORK.md says YouTube limits to about 1 MiB per URL and falls back to muxed 360p after a 403. The companion in the stack is a local build with a fix for media URLs lacking `pot` (iv-org/invidious-companion#413); upstream `latest` was broken for that in December. Companion routes: `/youtubei/v1/player` (key-protected, not reachable through the gate), `/latest_version`, `/api/manifest/dash/id/<id>`, `/api/v1/captions`, `/videoplayback` (a chunking proxy).
- Rate limit seen: about 50 video loads/day from the household IP produced `LOGIN_REQUIRED` on 2026-12-08. Test budgets stay at 4-6 loads/hour. A phone on the home Wi-Fi shares that IP with the NAS.

## Question 1: playback

### Options

**(a) Media3/ExoPlayer on the backend's streams** (Invidious DASH manifest or companion `/api/manifest/dash/id/<id>`).
Pros: stock Media3, MediaSession, PiP and background audio come with it; small. Cons: it is the path YouTube is removing. The repo already treats it as the fallback and documents its limits (1 MiB URLs, 403, muxed 360p). Whether it still serves HD today is not measured in this plan (no live load allowed); it is the first thing the spike measures.

**(b) A native SABR client under Media3.**
Facts found: there is no maintained SABR library in Kotlin/Java from upstream YouTube tooling that can simply be added as a dependency. What exists: LuanRT's `googlevideo` (TypeScript, the one this fork already uses); LibreTube v32.0 (2026) ships a Kotlin SABR client with a UMP parser and PO token support, per its release notes (license and code layout not verified; to check before porting); SmartTube has Java SABR classes inside an ExoPlayer 2.10.6 fork; the PipePipe fork of NewPipe has a large SABR implementation (about 5,100 extractor-side lines plus about 3,600 of player glue, per its docs); upstream NewPipe's issue 12248 is still an open coordination thread and NewPipeExtractor does not ship SABR. Grayjay was not researched. So the work is a port, with three Kotlin/Java references and one TypeScript reference that this fork already runs and has measured.

**(c) The existing web player inside a WebView in a Compose screen.**
Pros: the fastest way to parity of playback, and it keeps the fork's PO-token and SABR fixes for free. Cons: contradicts "native, stock components" for the one screen users look at longest; background audio, PiP, MediaSession, gestures and fullscreen all need bridges (the Capacitor app already carries Java for PiP and a media-session plugin, which is what a WebView solution would re-create); Chromium/WebView version drift on devices; and a SvelteKit page has to be served in a form that expects a Compose host.

### Recommendation

**(b) as the target, (a) as the first thing that plays, (c) only as an escape hatch.** Concretely, behind one interface `PlaybackSource` (`resolve(videoId) -> MediaSource + diagnostics`):

1. M3 starts with a **time-boxed SABR spike** (a debug-only module, no UI), because everything else in the player depends on its result: can a native client obtain a player response, mint or fetch a token, hold `STREAM_PROTECTION_STATUS` 1 for five minutes, and feed Media3?
2. Implementation of (b): the player response (`/youtubei/v1/player`) is fetched through the backend's `/api/proxy` (the app does not call YouTube directly; same allow-list, same session); the token comes from `POST /api/poToken` bound to the video id, refreshed by the same policy as `poTokenSession.ts`; the SABR POSTs go through the proxy or straight to googlevideo (a native client has no CORS constraint, and a phone's own egress may be kinder than the NAS's; measure which one YouTube accepts). UMP parsing, the SABR request protobuf and the segment-to-format demux are ported from `googlevideo` and `ShakaPlayerAdapter.ts` (this fork's tested copy), cross-checked against LibreTube's Kotlin. In Media3 the adapter is a custom `DataSource` plus a synthetic DASH-like timeline over the response's formats, so the player, caches, tracks, MediaSession and PiP are all stock Media3 pieces.
3. (a) ships as the automatic fallback (`engineFallbacks` already models this), so M3 has a working player before the SABR port finishes.
4. (c) is not built. If the spike fails and (a) is not good enough, the decision comes back to the owner with data; the cheapest rescue is a WebView screen showing the existing watch page, built then and not before.

On-device token minting (a hidden WebView running BotGuard, as LibreTube does) is a second-priority spike: FORK.md measured a page's own BotGuard as worse than the backend's in headless Chromium, but a real phone WebView was not tried. The backend mint stays the default.

### Risks specific to playback

| Risk | Mitigation |
|---|---|
| YouTube changes SABR or BotGuard; the port breaks | Same exposure the web player has. One interface, `StreamProtectionStatus` diagnostics copied from `poTokenSession.ts`, and the fallback (a) so the app degrades, not dies. Companion/Invidious upgrades stay deliberate (the stack pins them). |
| Token accepted at status 2 only (the UTC-zone failure) | Diagnostics surface it; backend zone is fixed in the stack; the spike's pass criterion is status 1 for five minutes. |
| About 50 loads/day bot check | Spike and tests budget at 4-6 loads/hour; unit tests replay recorded UMP fixtures instead of loading; the app caches player responses for a session. |
| Background play, PiP, MediaSession | Media3 `MediaSessionService` and `Activity` PiP are first-party; a `MediaSessionService` with a foreground service of type `mediaPlayback` keeps audio when the screen is off. These are why (a) and (b) beat (c). |
| Port licensing | Fork is AGPL; check the licence of every file ported (LibreTube is believed GPL; SmartTube and `googlevideo` to confirm) and record it in the port's header. |
| Casting | The web player's Cast works only for plain DASH/HLS; native Media3 + Cast SDK is a later, separate decision. Not in scope. |

## Question 2: API layer

- **HTTP**: Ktor client (OkHttp engine) with kotlinx.serialization. Ktor over Retrofit because the proxy and SABR calls need streaming bodies, per-request header policy and one place to attach the bearer; Retrofit would still need OkHttp for that. One `HttpClient` per profile, because the bearer and the base URL are per profile.
- **Two APIs**: `MaterialiousApi` (the table above) and `InvidiousApi` (the 25 functions in `src/lib/api/invidious/*`: feed, search, channel, playlist, video details, comments, subscriptions with the linked SID as `X-Invidious-Sid`, which the gate turns into the cookie Invidious reads). Models are written from the Invidious JSON the web client types in `src/lib/api/model.ts`, with `ignoreUnknownKeys`. The bearer goes only to the backend origin.
- **Crypto module** (`:core:crypto`): the libsodium operations above, with golden vectors generated by the web code (`libsodium-wrappers-sumo`) and committed, so Kotlin and TypeScript are proven to agree on login hash, secretbox, sealed box and subscription row keys. This is the first test written.
- **Storage per profile**: a profile directory keyed by profile id. Secrets (token, master key) are encrypted with an AES-GCM key held in the Android Keystore, one alias per profile, stored in DataStore (EncryptedSharedPreferences is deprecated; Tink's `AndroidKeysetManager` with a Keystore master key is an acceptable wrapper). Non-secret per-profile state (settings cache, local history, local subscriptions) in a Room database named per profile; the registry (id, label, username, server, added) and the active-profile pointer in a global DataStore. This also finishes what the web multi-user list leaves open (a per-profile local database, per-profile secure-storage prefixes).
- **keyValue sync**: a typed `Settings` layer over the `persistedStoreKeys` contract. Pull on sign-in and on open (with a freshness window), write-through on change, last write wins like the web client. Only keys the native app uses are modelled; unknown keys are left alone, so the web and native clients never clobber each other. `androidAutoPip` and friends are `excludeFromBookmarklet` keys the web app syncs too, so the native app can honour them.
- **Subscriptions**: two sources, as on the web: the Invidious link (feed and subscription list from Invidious) and the Materialious-owned list. M1 supports whichever the account uses (`subscriptionsFromInvidious`), reading `invidiousAuth` from keyValue.
- **Sign-in flows**: password (with the 2FA and captcha branches; the altcha captcha, if enabled on a server, needs a proof-of-work solver in Kotlin, and the household instance has registration closed so it is skipped there), and Quick Connect (receiver side first). Sending credentials to another device (the "approve" side) comes with settings in M4.
- **Profiles**: `ProfileRepository` with the same rules as `src/lib/profiles/` (dedupe by server + username, profile #1 is not special on native, Guest is a pseudo profile that is never listed). A switch is an in-process swap of the `ProfileScope` (HTTP client, DB, settings), no reload, so it is warm and needs no password. PIN: same behaviour the web picker specifies (4 digits, salted hash, three wrong tries add a 30 s wait, a lock for the tablet and not security); the hash uses the Argon2 already in the crypto module instead of PBKDF2. Removing a profile erases its Keystore alias, database and settings.

Open point for the owner: **Guest on this instance.** On the web Guest means trending with no account, but the household gate answers `/api/v1/*` only to a signed-in session, so Guest here would see nothing. Options: Guest as a real read-only Materialious account whose token ships in the app config (a secret in the APK: no), Guest disabled when the server `requireAuth` is true (recommended: honest, and the picker hides it), or a gate rule for a guest bearer. Decide before M1 ends.

## Question 3: architecture

**Stack** (matches OhMyShift/SingleMall, which build on this workstation and in CI): AGP 9.x, Kotlin 2.3.x, KSP, JDK 21, compileSdk/targetSdk 36, Compose BOM (the then-current one), Navigation 3, Room, DataStore, WorkManager, kotlinx.serialization, Roborazzi + Robolectric, a single `gradle/libs.versions.toml`. Versions are copied from OhMyShift at start and bumped together. `minSdk`: OhMyShift uses 31, the Capacitor app 24; the plan assumes 31 and needs a check that every household device is on Android 12 or later (open question).

**Modules** (more than OhMyShift's single module, because the player and the protocol code are the large, risky, separately testable parts):

```
android-native/
  app/              Activity, Application, nav graph, DI wiring, PiP, service declarations
  core/model        data classes, no Android
  core/crypto       libsodium operations, golden-vector tests (JVM)
  core/network      Ktor client, MaterialiousApi, InvidiousApi, session bearer rule (JVM)
  core/data         repositories, Room, DataStore, keyValue sync, profiles
  feature/profiles  picker, add account, PIN, Guest
  feature/feed      subscriptions feed, trending
  feature/search    search, suggestions
  feature/library   channel, playlist, history
  feature/player    watch screen, MediaSessionService, PlaybackSource
  playback/sabr     UMP, SABR client, PO token session (JVM, replay-tested)
  design            theme, expressive opt-in, string resources; no custom components
```

`core/*` and `playback/sabr` are plain Kotlin/JVM so their tests run without an emulator. Feature modules depend on `core/*` and `design`, never on each other; `app` wires them.

**DI**: manual constructor injection with a small `AppContainer` and a per-profile `ProfileScope`, no Hilt/Koin. Reasons: the owner's native apps use none; the one dynamic thing here (a scope that is rebuilt on profile switch) is easier explicit than as a Hilt custom component; fewer annotation processors on a constrained machine. Revisit if the graph outgrows it.

**Navigation**: Navigation 3 (`navigation3-runtime`/`ui`, `lifecycle-viewmodel-navigation3`). Typed keys: `Feed`, `Search`, `Library`, `Channel(id)`, `Playlist(id)`, `Watch(id, t)`, `Settings`, `ProfilePicker`. Two top-level stacks (Feed, Library) plus Search, each with its own back stack; the watch screen is a destination that a mini player and PiP can hold. Deep links for `https://yt.miro.micheledg.it/watch?v=` and `youtube.com` links, plus the existing `materialious-auth` scheme during transition.

**Adaptive**: Material 3 window size classes with `NavigationSuiteScaffold` (bar on phones, rail on tablets and unfolded foldables), Navigation 3 scenes for list-detail (feed/search list beside the channel or watch pane at Medium and up), video player as the detail pane in expanded widths, posture handling for foldables (tabletop: video above, controls below), landscape and fullscreen handled by the player screen. The grids use the stock adaptive grid; breakpoints follow window size classes, not hand-picked widths. Android TV and Chromebook layouts: noted, not planned. TV is covered by the Tizen app; a later native TV is a new top-level destination set, not a rewrite.

**Images**: Coil 3 with its OkHttp network fetcher; Invidious thumbnails come from the public `/vi/` paths, so thumbnails need no token. DeArrow thumbnail replacement is a later setting.

**Paging**: Paging 3 for feed, search results, channel videos, playlists, comments, with `RemoteMediator` only where a local cache is wanted (history). Invidious uses page numbers and continuation tokens; both fit `PagingSource`.

**Material 3 Expressive**: use only the library's stock components and its expressive theme entry point (opt-in annotation in one file, `design/`), with dynamic colour on and the user's theme choice from keyValue honoured where it maps. The Expressive APIs were still marked experimental at the time of the owner's other apps (OhMyShift pins "stable Material 3 only"); M1 starts by confirming which expressive components the current BOM exposes, and the plan does not depend on any one of them. No custom components also means no custom controls for the player: Media3's Compose UI building blocks and stock `Slider`, `IconButton`, `Surface` only.

**Interface copy**: follows the owner's global rule (no explanatory subtitles; text only for rules, irreversible consequences, definitions). Every screen is reviewed against it before its render is approved.

## Question 4: repo layout and CI

**Where**: `android-native/` at the top level of this fork (not under `materialious/`, which is the SvelteKit app, and not a separate repository). Reasons:

- The contract is this repository's server. CI already builds the full image and runs `ci/smoke.sh`; a native contract-test job can start that same image (or the node build) and run the Kotlin `core/network` and `core/crypto` tests against it with a throwaway account, so a server change that breaks the native app fails in the PR that causes it. A separate repo loses that.
- Upstream sync is a daily merge of `upstream/main`; a new top-level directory cannot conflict with it.
- One place for docs, the signing secrets and the release flow.
- Cost: the fork's Markdown-only path filter on `fork-image.yml` must keep ignoring `android-native/**` (native changes must not rebuild and publish the server image). The existing `fork-image.yml` filters on "something other than Markdown"; it needs an explicit ignore for `android-native/**`.

**CI** (`.github/workflows/fork-android-native.yml`):

- on pull request and push touching `android-native/**`: `./gradlew testDebugUnitTest lintDebug verifyRoborazziDebug` plus the contract job; no APK kept.
- on tag `native-v*`: build `assembleRelease`, sign with `apksigner` exactly as `fork-android.yml` does (zipalign 16 KB, `--v4-signing-enabled false`, keystore decoded into a temp dir, removed in an `always()` step), upload to the GitHub release.
- Version: `versionCode` and `versionName` from the tag, like OhMyShift (`MATERIALIOUS_VERSION_CODE`, derived, not hand-edited). The Capacitor workflow stays unchanged and keeps its `android-v*` tags.

**Package id and signing**:

- **Reuse the existing signing key.** One key already signs the fork's APKs (secrets `ANDROID_SIGNING_KEY`, `ANDROID_KEY_ALIAS`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_PASSWORD`). A second key would be a second thing to lose; Android lets one certificate sign several packages.
- **During the transition use a new id**, `it.micheledg.materialious` (debug `.debug`), installed beside the Capacitor app. Nothing is lost if the native app is bad, and the two can be compared on one phone.
- **At parity, cut over under the old id** `us.materialio.app`, with a higher `versionCode` than the last Capacitor build (315 at this writing), signed by the same key. Android treats it as an update, so users see no reinstall. Whether the new app can import the old app's saved profiles is **not verified**: the Capacitor secure-storage plugin keeps its values in the app's own storage and Keystore, which a same-uid native app can read, but the exact format must be inspected in a spike before this is promised; if it is not readable the cutover is a one-time sign-in per profile, by Quick Connect, which the design makes cheap.
- **The key is the single point of failure for an in-place update.** FORK.md describes the secrets, not a backup. Before the cutover, check that the keystore and its passwords are backed up the way the owner's other projects do (the `coding:aws-project-bootstrap` skill's SSM split-parameter procedure, with the restore proven by sha256); I did not find evidence of such a backup for this key and did not query AWS.

## Question 5: testing

Follows `testing-setup` and OhMyShift's conventions.

| Layer | Tool | What | Runs in CI |
|---|---|---|---|
| Unit (JVM) | JUnit 4, kotlinx-coroutines-test, Turbine | crypto golden vectors; bearer-origin rule (port of `test/android-session-bearer.test.mjs`); profile registry and PIN rules (port of `profiles-add-account.test.ts`); keyValue merge; Quick Connect state machine; Invidious/Materialious JSON fixtures; UMP parser and SABR request builder on recorded byte fixtures | yes, every push |
| Contract | same JVM tests against the fork's own server in a container (`ci/smoke.sh` setup) | register, login, Quick Connect round trip, keyValue write then read through Kotlin crypto, 401 shapes | yes, on `android-native/**` and `materialious/src/routes/api/**` changes |
| Compose UI | `ui-test-junit4` on Robolectric | picker, add-account, PIN, feed states (loading, empty, error, content), player controls with a fake player | yes |
| Screenshot | Roborazzi on Robolectric, `design/shots/` committed, `verifyRoborazziDebug` | each screen in light, dark and large font (1.3x as OhMyShift, and 2.0x because the owner checks 200% text), phone and expanded width, plus the unfolded foldable shape | yes (verify); records are a deliberate local step |
| Media | Media3 test utils, a fake `DataSource` serving fixtures | track selection, error recovery, fallback from SABR to DASH | yes |
| Instrumented | `connectedDebugAndroidTest` on a managed device or a physical phone | playback end to end against the real instance, PiP, background audio | no: manual, budgeted (4-6 loads/hour) |

Design work goes through the `ui-design-workflow` skill: HTML variants decide direction, then the real Compose renders (Roborazzi PNGs) decide pixels and are what the owner approves. The verify gate on this machine is the OhMyShift one (`wsmon run ... ./gradlew ... --max-workers=1`, then `./gradlew --stop`); the Gradle build is heavy, so it is run by one worker at a time.

## Question 6: milestones

Estimates are Sonnet-agent working time including review and fixes, one build at a time on this workstation; they assume the previous milestone is merged. They are ranges, not promises.

**M0, spikes (parallel with M1, 1-2 days of agent time).** (1) Argon2id 1 GiB login hash on a real household phone with Lazysodium. (2) The SABR spike above, budgeted. (3) Can a same-uid native app read the Capacitor secure-storage values. Output: three short appendices to this note and a go/no-go per item.

**M1, skeleton, sign-in, multi-user, subscriptions feed (about 5-8 days).** Gradle build and version catalog, modules `app`, `core/*`, `design`, `feature/profiles`, `feature/feed`; CI workflow and signing; the crypto module with golden vectors; first-run server screen (prefilled with `https://yt.miro.micheledg.it`, `GET /api/config` probe, accepts 401/403 like the web app); password sign-in with 2FA; Quick Connect receive; profile registry, picker, switch without password, add account, delete, optional PIN, Guest decision applied; per-profile Keystore secrets and Room; Invidious link read from keyValue; subscriptions feed (Invidious or Materialious source) with Paging and Coil; adaptive shell (bar/rail); theme from synced settings; Roborazzi shots for each screen. Exit: install beside the Capacitor app on a phone and a tablet, add two profiles, switch both ways with no password, feed shows. Everything in M1 can be verified without loading a video.

**M2, search, channel, playlists, history (about 5-7 days).** Search with suggestions, channel page (videos, playlists, about), playlists (Materialious-owned and Invidious), watch history list and per-video progress sync (encrypted history route), subscribe/unsubscribe, trending, hashtag, notifications, deep links, list-detail scenes. Exit: all browsing paths of the web app work; video cards open a placeholder detail screen with metadata and comments.

**M3, player (about 8-15 days; the range is the SABR spike).** M3a (3-4 days): Media3 on the fallback streams, `MediaSessionService`, background audio, PiP, fullscreen and rotation, captions, speed, quality, chapters, SponsorBlock segments, DeArrow, resume position, queue and autoplay. M3b (5-10 days): `playback/sabr` and the Media3 data source, token session and refresh, status diagnostics, fallback policy. Exit: the spike's five-minute status-1 run on the phone, then a manual session within the load budget; background play with the screen off; PiP.

**M4, settings, sync, polish (about 4-6 days).** All settings screens mapped to the synced keys (theme, player, SponsorBlock, DeArrow, engine fallbacks, Invidious link), Quick Connect approve side, 2FA management, password reset, account deletion, download of videos if the owner still wants the Android local downloads (`docs/superpowers/specs/2026-12-07-android-local-downloads-design.md` is its own design and is not assumed here), update check, error and empty states, accessibility pass (TalkBack, 200% text), the copy sweep.

**Parity and retirement.** Parity checklist built from the web app's feature list, signed off by the owner on his phone and the tablet; two weeks of daily use; then the cutover release under `us.materialio.app`, the Capacitor workflow frozen (kept for rebuilds, not deleted), and the Capacitor Android project, `nodejsAndroid` and the `@capacitor/*` plugins removed from the SvelteKit build in a separate change. Total, to parity: about 22-36 agent days, dominated by M3b.

## First milestone, concretely

M1 is the first one built. The first pull request inside it is the contract and crypto module, because every later screen depends on it and it is testable without a UI:

1. `android-native/` skeleton: Gradle wrapper, `libs.versions.toml` copied from OhMyShift, modules `core:model`, `core:crypto`, `core:network`; no UI.
2. `core:crypto` with Lazysodium: `deriveLoginHash`, `deriveDecryptionKey`, `openMasterKey`, `secretbox`/`open`, `sealOpen`, `rowKey`; golden vectors produced by a script that uses `libsodium-wrappers-sumo` from `materialious/node_modules`, committed as JSON.
3. `core:network`: `GET /api/config`, public salts, login, `me`, logout, keyValue get/put, the session-bearer rule with a Kotlin port of its tests.
4. The contract job in CI against the fork's own image.

Then the profile layer, the picker and the feed on top of it.

## Evidence and open questions

Sources:
- LibreTube v32.0 release notes (SABR, UMP parser, SABR client, PO token commits): https://github.com/libre-tube/LibreTube/releases
- NewPipe, "Coordinating efforts on SABR implementation": https://github.com/TeamNewPipe/NewPipe/issues/12248 (still open, last event 2026-12-08; references `googlevideo`, `yt-sabr-shaka-demo`, SmartTube)
- yt-dlp PO token guide (tokens are per client and bound to the video id): https://github.com/yt-dlp/yt-dlp/wiki/PO-Token-Guide
- PipePipe documentation on its SABR implementation: https://priveetee.github.io/Docs-PipePipe/developer-guide/sabr-origins.html
- This repository's own measurements: [FORK](./FORK.md), "Playback path" and "Playback token: what was measured".

Open questions for the owner:

1. Guest on a gated instance (see Question 2).
2. `minSdk` 31 or lower: which devices must the app run on?
3. Cutover under `us.materialio.app` as an in-place update, or leave both installed for good?
4. Is the Android local downloads design (2026-12-07) part of parity or a separate item?
5. Is a keystore backup in place for this fork's signing key?

## Spike result: native SABR on the JVM (2026-12-10)

Code: `android-native/` (`core:network`, `playback:sabr`, `tools:sabr-probe`). The `app` module (Media3 wiring) is not built yet.

Result: PASS, on one real video (a 10 minute public video, itags 140 audio and 136 video, direct path).

| Run | Requests | Audio contiguous | Video contiguous | Stream protection |
|---|---|---|---|---|
| Downloader (as fast as the server answers) | 14 | 5:19 | 5:09 | 1 throughout |
| Paced like a player (playhead follows the wall clock, 20 s readahead, 5 min of real time) | 19 | 349 s | 335 s | 1 on all 19 answers |

No `sabr.media_serving_enforcement_id_error`, no gaps or overlaps, and ffmpeg decodes the saved files without errors. The paced run is the one that matters: status 1 holds past the 65 s after which a pending token would stop serving media. The token was never refreshed (`tokenGeneration=0`).

Live loads used: 2 recorded in the budget log, and 4 real `/player` requests (3 failed proxy attempts, 1 direct). The 8 loads of the run budget were not exhausted. The emulator was not used.

### Decisions and findings

1. **Wire format is a byte-for-byte port.** The request encoder matches the golden bytes generated by googlevideo 5.1.0 (MIT, the port source). Zero and false fields that the TypeScript client sets must be written too.
2. **The `n` challenge is required for the SABR URL**, not only for classic format URLs. Without the solved `n` the first POST is a 403. The spike solves it with a node crutch (YouTube.js analyzer on `base.js`), which does not exist on a phone. Options for M3, in order of preference: a backend endpoint (`/api/nsig`, the backend already carries the JS stack and a cache per player id), or an embedded engine (Rhino) with a Kotlin port of the extraction. Blocker for production, not for the spike.
3. **Login needs the altcha captcha** on this instance (earlier assumption: none). Solved natively: PBKDF2/SHA-256, password = 16 byte nonce followed by a big-endian counter, about 1 s multithreaded. Argon2id (libsodium parameters, 1 GiB) is done with BouncyCastle and verified against libsodium output. The whole sign-in takes about 13 s on the workstation; the 1 GiB Argon2 will be heavier on a phone and needs measuring.
4. **Direct versus proxy.** The `/player` request through the backend proxy returned `LOGIN_REQUIRED` until the Innertube session was built the way YouTube.js builds it (`/sw.js_data`, `/youtubei/v1/config` for the config hashes, player id from `/iframe_api`, `signatureTimestamp` from `base.js`). The proxy path is still unverified after that fix; the pass is on the direct path. The signed URL is bound to `ip=`: the player request, every SABR request and the PO token must leave from one egress.
5. **PO token** comes from `POST /api/poToken` on the backend, bound to the video id, in about 0.7 to 1 s. The server time zone must be Europe/Rome (deployed).
6. **Failure handling** is covered by 17 scripted tests with a fake clock: backoff doubling from 500 ms capped at 5 s, redirect, fallback host after an I/O error, reload after an expired address, stop after two consecutive 403s, stall detection, and `LOGIN_REQUIRED` returned at once instead of retried (retries on it burned requests during the spike).
7. **Format choice** prefers stereo AAC, no voice boost, original track, and 30 fps H.264 at 720p or below; the first run picked surround and 60 fps.
8. **LibreTube licence.** LibreTube is GPL-3.0. GPLv3 section 13 allows combining GPL-3.0 code with AGPL-3.0 code, so reuse in this AGPL-3.0 fork is legally possible. Nothing was copied: the port source is googlevideo (MIT) and the fork's own TypeScript; LibreTube stays a reference to read.

### Tests

    cd android-native
    ./gradlew :playback:sabr:test :core:network:test --max-workers=1     # 42 tests, 0 failures

Covers: wire golden bytes, UMP reader (split chunks, 5 byte varints), URL handling (signed query untouched), the request loop, Argon2id against libsodium, the Innertube session request, and recorded fixtures (`playback/sabr/src/test/resources/fixtures/bbb`: a scrubbed player response and the first UMP answers, with no visitor data, signature, PO token or bearer).

Probe, for a manual re-run (uses live loads; budget file `~/.materialious/sabr-probe-loads.log`, 4 per hour):

    tools/sabr-probe/build/install/sabr-probe/bin/sabr-probe run <videoId> --direct --paced --minutes 5 --web-dir <materialious web dir>

### Next steps

- M3: the `n` solver (backend endpoint or embedded), then verify the proxy path for `/player` and a SABR run that stays on one egress.
- M3: wrap `playback:sabr` in a Media3 `MediaSource` (two tracks fed from `SegmentSink`, seek via a new request at the target time) and check mid-session seek, quality switch and token refresh on a video longer than 6 hours of address validity.
- M1: `core:network` is ready for sign-in, config and PO token; measure Argon2id 1 GiB on a low-end phone before fixing the sign-in UX.
