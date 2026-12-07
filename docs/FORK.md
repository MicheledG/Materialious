# The fork

This repository is a personal fork of [Materialious](https://github.com/Materialious/Materialious). `origin/main` follows `upstream/main`; on top of that it carries the CI pipeline, the "Multi-user" work described below, and this document. Application code and upstream workflows are otherwise left untouched.

## What the pipeline does

`.github/workflows/fork-image.yml` runs on three triggers:

- daily at 03:17 UTC, and on demand (`workflow_dispatch`): merge `upstream/main` into `main` and push;
- on every push to `main` that changes something other than Markdown.

The `sync` job is skipped on a push. When it runs and the merge conflicts, it aborts the merge, opens (or comments on) an issue titled "Upstream sync conflict" labelled `ci-failure`, and stops. After a successful sync the same run continues — a push made with `GITHUB_TOKEN` does not trigger other workflows, so the build cannot wait for a new run.

`build-test` builds `materialious/FullDockerfile` for `linux/amd64` and runs `ci/smoke.sh` on it:

- `/api/config` answers 200 and carries a version;
- without a session every `/api/user/*` route answers 401 and none answers 5xx (the regression that once broke a deployment);
- the front end answers 200;
- a user can register, log in, and read its own settings;
- with the previously published image pulled, a database created by it is upgraded by the candidate and an old session keeps working, never answering 5xx.

`publish` pushes the same image the smoke test ran, tagged `latest`, the `version` from `materialious/package.json`, and `sha-<short sha>`.

If `build-test` or `publish` fails on a scheduled run, an issue labelled `ci-failure` is opened or commented on. Nothing is published in that case, so the deployment keeps running the previous image.

## The published image

```
ghcr.io/micheledg/materialious:latest
```

It runs like the image described in [DOCKER-FULL](./DOCKER-FULL.md): SQLite by default on `/materialious-data`, `COOKIE_SECRET` of at least 16 characters, `PUBLIC_INTERNAL_AUTH=true`.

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

`npm test` runs the `shared` package's tests and then `node --test test/`. The plain Node runner cannot read TypeScript, so `test/typescript-source.mjs` is loaded with `--import` and resolves `.js`-style relative imports to their `.ts` sources. Modules that are tested must not import `svelte/store`, SvelteKit or the browser: the pure logic lives in `src/lib/profiles/registry.ts`, `src/lib/profiles/credentialKeys.ts` and `src/lib/profiles/pending.ts`, and `src/lib/profiles/store.ts` is the thin layer that talks to storage. `test/profiles-add-account.test.ts` covers the add/sign-out flows as the registry writes they are: id allocation, the list after a successful sign-in, after a cancel, and after a sign-out with another profile left. The same holds for `src/lib/server/mediaTicket.ts` (the tickets' format) and `src/lib/server/castMediaRules.ts` (what a ticket may reach; tested in `test/cast-media-rules.test.ts`, including the SSRF cases). The key and the configured instances live in `castTicketKey.ts`, which reads SvelteKit env; `test/proxy-refactor.test.ts` pins the general proxy's forwarded and response headers, since its helpers now live in `proxyTarget.ts` and are shared.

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
