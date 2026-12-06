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

Several accounts on one device, each keeping its own session, master key and settings. Built upstream in small steps; this fork currently carries the first one.

**Done — profile registry.** `materialious/src/lib/profiles/` keeps the list of accounts this device has been signed in to (`id`, label, kind, username, server or Invidious instance, when it was added), and which one is active. A profile is a client-side bundle only: the server knows nothing about profiles and needs no schema change.

- The account already signed in stays **profile #1**. Its credentials remain in the storage keys a single-account install has always used (`rawMasterKey`, `materialiousAuthToken`, `authToken`), so upgrading changes nothing on disk and a single user sees no difference.
- Signing in registers the account, once per server and session, with the username read from `/api/user/me`. Signing out, or pointing the app at another server, removes it from the list.
- a second profile writes its three credential keys under `<id>`. This is implemented and unit-tested but **switched off** (`namespacingEnabled` in `profiles/store.ts`): nothing can switch profiles yet, so opening the slot would only duplicate the same session.
- Profiles are deduplicated by server (or Invidious instance) and username, case-insensitively.

There is **no switcher UI** yet. What is left for the next steps, in the order the design report recommends:

1. a delegating storage so each profile hydrates its own settings and caches, per-profile secure-storage prefixes on Android, and a per-profile Dexie database (legacy name for profile #1);
2. `switchProfile()`, which saves the outgoing profile's credentials, tears down the player and watch party, and loads the incoming ones, plus the server-side session activation;
3. Quick Connect into a new profile instead of overwriting the current account;
4. the switcher itself on phone, tablet and TV, with logout split into "switch profile" and "sign out this profile".

### Tests

`npm test` runs the `shared` package's tests and then `node --test test/`. The plain Node runner cannot read TypeScript, so `test/typescript-source.mjs` is loaded with `--import` and resolves `.js`-style relative imports to their `.ts` sources. Modules that are tested must not import `svelte/store`, SvelteKit or the browser: the pure logic lives in `src/lib/profiles/registry.ts` and `src/lib/profiles/credentialKeys.ts`, and `src/lib/profiles/store.ts` is the thin layer that talks to storage. The same holds for `src/lib/server/mediaTicket.ts`, the signed-media tickets: `node --test` drives it directly, and its routes import it; the key it is built from lives in `castTicketKey.ts`, which does import SvelteKit.

## Make the package public once

Packages are private by default. After the first successful publish:

1. Open the account's Packages page (Profile → **Packages**), choose `materialious`, then **Package settings**.
2. Under **Danger Zone**, **Change visibility** → **Public**, and confirm.

From then on the deployment can pull `ghcr.io/micheledg/materialious:latest` anonymously, for example with a scheduled `docker compose pull && docker compose up -d`.

## Casting

The player shows a Cast button, next to AirPlay, only where the engine exposes Remote Playback (`HTMLMediaElement.prototype.remote`), and never on Android TV. It uses the browser's own target picker (cast devices on Chromium, the system route on Android WebView); there is no Cast SDK and no receiver app.

A cast receiver fetches the stream itself, without this device's session, so most videos cannot be cast:

- **Castable:** a plain DASH or HLS manifest another device can fetch — the companion manifest (`<companion>/api/manifest/dash/id/<id>`) and Invidious manifests without `?local=true`.
- **Not castable:** YouTube.js/SABR playback (`sabr://`, `googlevideo` media URLs), the Android app's local proxy, and `?local=true` on an instance whose proxy requires auth. Tapping Cast then shows "Cast is unavailable for this video".

What the protocol sends is the media element's `src`, not the MediaSource Shaka feeds it: the button points the element at the castable manifest, asks the browser to pick a target, and Shaka takes the element back on the next load. Whether a given target plays DASH is the target's own capability.

The detection rule lives in [`materialious/src/lib/player/cast.ts`](../materialious/src/lib/player/cast.ts) and is unit-tested with the rest of the suite (`node --test test/`).

### Signed media URLs for casting

On an instance with `PUBLIC_REQUIRE_AUTH=true` (the published image), playback goes through `?local=true` and the proxy answers only a session cookie or a bearer token. A cast receiver sends neither, so the server hands out a **signed media URL** instead: a short-lived ticket, minted for a logged-in user, that any device can fetch for a few minutes.

- `GET /api/castTicket` (logged in, `no-store`) mints a `manifest` and a `media` ticket and returns them with the origin to build URLs on. An instance that does not require auth answers 404: there a receiver fetches the same files without one.
- `GET /api/castMedia/manifest/_/<ticket>?u=<manifest>` serves a manifest and rewrites its `<BaseURL>` elements to `GET /api/castMedia/media/_/<ticket>?u=<segment>&o=<instance>`; `GET /api/castMedia/media/_/<ticket>?…` serves one media file. The ticket is in the path, which keeps it out of the query string a receiver may log; `u` is the upstream URL and `o` the Invidious instance.
- A ticket is `base64url(json).base64url(HMAC-SHA256)`: video id, scope (`media` or `manifest`), minting user, expiry. It lives **10 minutes**, grants one video and one scope, and is signed with a key derived by HKDF from **`COOKIE_SECRET`**, so nothing new is configured. Rotating `COOKIE_SECRET` invalidates outstanding tickets along with sessions.
- The media route trusts the ticket for the session and nothing else: the upstream must be on the instance named in `o` (the origin of the manifest the client came from) and carry the video id in its path or `id`. The proxy's own allow-list is deliberately not reused — it covers the YouTube API hosts. Redirects are not followed, so the route cannot be steered elsewhere.
- The route checks the ticket before fetching, passes `Range`, `If-Range`, the ETag and the upstream's size and cache headers back, and holds the response to `Cache-Control: private, max-age=60` so a shared cache never keeps one viewer's media. Unlike the proxy it has no 10-second timer: the streaming body is only bounded by the ticket's expiry.
- Tickets are bearer credentials: never log them. The route reports failures without echoing the URL.

In the player, a video that the directly-fetchable rule rejects on an auth-requiring instance gets a ticketed source: for the current video as it loads (so the target picker has something to send) and again when Cast is tapped, when any tickets were already held. A ticketed DASH manifest is handed to the receiver as is; its segments are fetched by the receiver from this server, never by the sending page.

Limits: a receiver that asks for a manifest after the ten minutes are gone gets `403`, and nothing renews a ticket mid-cast. Every `<BaseURL>` a manifest names is rewritten when it points at the instance; one that points at another host (a CDN) is left as is and fetched by the receiver without a ticket. The Android app's local proxy and the YouTube.js/SABR path are still not castable.

## Make the package public once

Packages are private by default. After the first successful publish:

1. Open the account's Packages page (Profile → **Packages**), choose `materialious`, then **Package settings**.
2. Under **Danger Zone**, **Change visibility** → **Public**, and confirm.

From then on the deployment can pull `ghcr.io/micheledg/materialious:latest` anonymously, for example with a scheduled `docker compose pull && docker compose up -d`.

## Casting

The player shows a Cast button, next to AirPlay, only where the engine exposes Remote Playback (`HTMLMediaElement.prototype.remote`), and never on Android TV. It uses the browser's own target picker (cast devices on Chromium, the system route on Android WebView); there is no Cast SDK and no receiver app.

A cast receiver fetches the stream itself, without this device's session, so most videos cannot be cast:

- **Castable:** a plain DASH or HLS manifest another device can fetch — the companion manifest (`<companion>/api/manifest/dash/id/<id>`) and Invidious manifests without `?local=true`.
- **Not castable:** YouTube.js/SABR playback (`sabr://`, `googlevideo` media URLs), the Android app's local proxy, and `?local=true` on an instance whose proxy requires auth. Tapping Cast then shows "Cast is unavailable for this video".

What the protocol sends is the media element's `src`, not the MediaSource Shaka feeds it: the button points the element at the castable manifest, asks the browser to pick a target, and Shaka takes the element back on the next load. Whether a given target plays DASH is the target's own capability.

The detection rule lives in [`materialious/src/lib/player/cast.ts`](../materialious/src/lib/player/cast.ts) and is unit-tested with the rest of the suite (`node --test test/`).

### Signed media URLs for casting

On an instance with `PUBLIC_REQUIRE_AUTH=true` (the published image), playback goes through `?local=true` and the proxy answers only a session cookie or a bearer token. A cast receiver sends neither, so the server hands out a **signed media URL** instead: a short-lived ticket, minted for a logged-in user, that a device without a session can fetch for a few minutes.

- `GET /api/castTicket` (logged in) mints the tickets, with `Cache-Control: no-store`. Only an instance that requires auth has this route; elsewhere a receiver fetches the same files without one.
- `GET /api/castMedia/media/_:ticket?u=<url>` serves one media file, `GET /api/castMedia/manifest/_:ticket?u=<url>` serves a manifest; both take the ticket in the path and the upstream URL in `u`. `_` is the published video id: a ticket names one video, so the id in the path is not an order.
- The ticket is `base64url(json).base64url(HMAC-SHA256)`: video id, scope (`media` or `manifest`), minting user, expiry. It lives 10 minutes, never grants another video or the other scope, and the key is derived from **`COOKIE_SECRET`** (HKDF, purpose-separated), so nothing new has to be configured. Rotating `COOKIE_SECRET` invalidates outstanding tickets along with sessions.
- The media route checks the ticket before fetching anything, then enforces the same target allow-list as the proxy: a ticket replaces the session check for one video, never widens what can be fetched. Its upstream request ends only when the wait for response headers passes 60 seconds, not when the body takes long: unlike the proxy's 10-second timer, a slow segment is not truncated. `Range`, `If-Range`, `ETag` and the upstream's cache headers come from the upstream and are passed back.
- It follows redirects by hand like the proxy, and the casting device alone may cache a response, for one minute.
- Tickets are bearer credentials: the client never logs them, and they should be kept out of access logs too.

In the player, a video the directly-fetchable rule rejects on an auth-requiring instance gets a ticketed source instead, minted for the current video as it loads so the target picker has something to send. Tapping Cast asks for tickets again when any were already held, so a picker left open does not hand out URLs about to expire. A ticketed DASH manifest is handed to the receiver as is; its segments are fetched by the receiver, not by this page. A ticketed media URL (live HLS) goes on the element itself, and a connected receiver is pointed at it too, since the sending element cannot hand over the MediaSource Shaka owns.

Limits: a receiver that fetches a manifest after the ten minutes are gone gets `403`, and nothing asks for a new ticket mid-cast. The Android app's local proxy and the YouTube.js/SABR path are still not castable, and neither is a video whose media is not an Invidious manifest.

