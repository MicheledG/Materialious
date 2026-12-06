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

`npm test` runs the `shared` package's tests and then `node --test test/`. The plain Node runner cannot read TypeScript, so `test/typescript-source.mjs` is loaded with `--import` and resolves `.js`-style relative imports to their `.ts` sources. Modules that are tested must not import `svelte/store`, SvelteKit or the browser: the pure logic lives in `src/lib/profiles/registry.ts` and `src/lib/profiles/credentialKeys.ts`, and `src/lib/profiles/store.ts` is the thin layer that talks to storage. The same holds for `src/lib/server/mediaTicket.ts` (the tickets' format) and `src/lib/server/castMediaRules.ts` (what a ticket may reach; tested in `test/cast-media-rules.test.ts`, including the SSRF cases). The key and the configured instances live in `castTicketKey.ts`, which reads SvelteKit env; `test/proxy-refactor.test.ts` pins the general proxy's forwarded and response headers, since its helpers now live in `proxyTarget.ts` and are shared.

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
