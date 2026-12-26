# Playback clients: plain streams first, SABR as the fallback

Why: every SABR playback runs a long-lived session against YouTube (a BotGuard
playback token per video, a streaming session for the whole watch), and it is
the bot wall's main trigger for a home IP. Some InnerTube clients answer
`/player` with plain stream URLs that play to the end and need no playback
token. The server asks those first and the page plays them; SABR stays as the
fallback for every case where they do not work.

Egress is unchanged: a signed googlevideo URL only works from the address that
asked for it, so the backend asks YouTube and the page fetches every stream
through the backend's own `/api/proxy`, as SABR already does.

## Flow

1. The page loads the watch page as before (`getVideoPageYTjs`: the WEB `/player` and `/next`).
2. For a non-live video that has a SABR response, `continueVideoPlayerYTjs` asks
   `POST /api/plainPlayer {videoId}`.
3. The server (`src/lib/server/youtube/plainPlayer.ts`) answers, in this order:
   - kill switch on, or the video is SABR-preferred (6 h), or the global pause
     is active, or the video was walled in the last 90 s: `{source: "sabr", reason}`
     with no request to YouTube;
   - otherwise each client of the list in turn, with the persisted visitor
     identity: the first one with `playabilityStatus OK` and formats wins and
     the answer is `{source: "plain", client, formats, lengthSeconds, captionTracks, details,
     expiresInSeconds}`. `details` is the video's own title, channel (name and id), view count and
     thumbnails from the same response, optional: the web watch page shows them before its own
     responses arrive, and a client that ignores the field loses nothing;
   - a live: `{source: "sabr", reason: "live", live: {client, hlsUrl}, details}`. The playlist needs
     no session, so it plays also where the page's own WEB client is walled;
   - a scheduled video: `{source: "sabr", reason: "upcoming", startsAt, details}`, `startsAt` in
     seconds. In both cases `source` stays `sabr` so that an older app ignores the new fields;
   - every client walled: one new visitor identity and one more pass; still
     walled: global pause and a 90 s memo of the video, `{source: "sabr", reason: "walled"}`.
4. On `plain`, the page builds a DASH manifest (`src/lib/player/plain/dash.ts`),
   each format one `SegmentBase` file whose URL is the proxied googlevideo URL,
   and hands it to Shaka. `video.plain` is set, so `injectSabr` does nothing and no
   playback token is minted (one is minted only for the captions' URLs, and a
   failed mint only costs the captions).
5. On `sabr` with `live`, the page hands the playlist to Shaka, which plays it through the proxy;
   with reason `upcoming` it shows the start time. On any other `sabr` (or any failure to ask) the page does exactly what it did before.
6. A 403 on a plain stream (`Player.svelte` `fallBackFromPlain`): after playback
   began (more than 5 s in) it is a cut-off, so the page calls
   `POST /api/plainPlayer/report {kind: "cutoff"}`; the server remembers SABR for that video for
   6 h and the page reloads at the same position, which now takes SABR. A 403 at the start
   gets one reload with a fresh response first; a second one is treated as a cut-off.

The page also reports `{kind: "wall"}` when its own WEB `/player` answers with the
bot wall, so the server's pause covers walls it did not see itself.

## Wall hygiene (`src/lib/youtube/botWall.ts`, `visitorStore.ts`)

- Detection: `LOGIN_REQUIRED` mentioning "bot", or with no reason, or any status whose
  text says "protect our community", or a Google `/sorry/` address as the answer's URL.
  An age gate or a private video is not a wall.
- Visitor identity: persisted in `youtube-visitor.json` (mode 0600) in the state
  directory, used for up to 7 days, replaced at most twice in 6 hours, only when
  every client was walled.
- Global pause after a wall: `min(1800, 60 * 2^n)` seconds, `n` counting walls in a
  row; one good answer resets it. During a pause the server asks YouTube for nothing
  optional: plain lookups answer SABR at once and `plainPrefetchPaused()` is true for
  any prefetch (nothing on the server prefetches today).

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `PLAIN_CLIENTS_DISABLE` | unset | `1` is the kill switch: every video plays over SABR as before. Restart the container. |
| `PLAIN_CLIENTS_FILE` | unset | Path of a JSON client list; re-read whenever the file's mtime changes, no restart. A file that does not parse is logged and ignored. |
| `PLAIN_CLIENTS_JSON` | unset | The same list inline (used when no file is named). |
| `PLAIN_CLIENTS_STATE_DIR` | beside the SQLite database, else the temp dir | Where `youtube-visitor.json` lives. In the NAS stack this is the mounted `/materialious-data`, so the identity survives a recreate. |
| `PLAIN_WEB_CLIENT_VERSION` | `2.20260708.00.00` | WEB client version used only to ask for a visitor identity. |
| `PO_TOKEN_TRUST_ATTEMPTS` | `2` | Mints tried when the integrity token is above the trusted size (1 turns the retry off, max 5). |

## Updating the client list

The defaults are in `src/lib/server/youtube/plainClients.ts`. To swap a retired
client or bump a version without a release, write a file and point
`PLAIN_CLIENTS_FILE` at it (mount it into the container):

```json
{
  "clients": [
    {
      "name": "VISIONOS",
      "id": 101,
      "userAgent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
      "context": {
        "clientVersion": "1.02",
        "deviceMake": "Apple",
        "deviceModel": "RealityDevice17,1",
        "osName": "visionOS",
        "osVersion": "26.5.23O471"
      }
    },
    { "name": "IOS_PRODUCER", "id": 92, "enabled": false, "userAgent": "...", "context": { "clientVersion": "0.147.945" } }
  ]
}
```

`id` is `X-YouTube-Client-Name`; `context` is merged into `context.client`;
`"enabled": false` skips an entry. Order is the order tried. The server logs
`[PlainPlayer] Loaded N plain clients from ...` on every successful reload.
Current values for these clients are tracked by yt-dlp and by TubeHaus's
`engine.py`.

## PO token (shared/src/integritySize.ts)

Tokens were already minted per video (`contextData` = the video id), with a fresh
challenge each time. New: the GenerateIT integrity token's decoded size is
measured. 64 or 65 bytes is trusted; above that YouTube keeps new visitors waiting
(stream protection status 2), so the mint is repeated with a fresh challenge, at most
`PO_TOKEN_TRUST_ATTEMPTS` times, keeping the smallest. The size is logged as
`integrityTokenBytes` in the `[PoToken] Minted` line. TubeHaus measured the bands on the
`att/log` token; whether GenerateIT's token has the same bands is to be confirmed from
those logs after deployment. If it never gets under 66 the retry only costs time: set
`PO_TOKEN_TRUST_ATTEMPTS=1`.

## After deploying: what to verify

1. A first video load: browser console shows `[Plain] Playing plain streams` with the
   client name, the video plays, seeking works, and no `[SABR]` lines appear.
2. Server log: no `Plain client list rejected`; `youtube-visitor.json` exists in the data volume.
3. Play a long video past two minutes (the cut-off case): either it plays through, or
   the console shows `Plain stream refused` followed by SABR and the server logs
   `plain stream cut off, SABR from now on`.
4. Captions still load (they need the playback token that plain mode mints only for them).
5. The Android/Tizen builds: the manifest's proxied URLs carry the session as the SABR ones do.
6. `[PoToken] Minted` lines: `integrityTokenBytes` distribution, to judge the size heuristic.
7. Kill switch rehearsal: `PLAIN_CLIENTS_DISABLE=1`, restart, `[Plain] Using SABR` with reason `disabled`.

## Native Android app

The native app builds its own InnerTube session and talks to `/api/proxy`, `/api/poToken`
and `/api/nsig` itself, so it does not get this for free. To benefit it needs: a
`POST /api/plainPlayer` call in `BackendClient`; a DASH or progressive source for
ExoPlayer built from `formats` (init and index ranges per format, every URL through
`/api/proxy`); on a 403 past the start of the file a `POST /api/plainPlayer/report`
`{kind: "cutoff"}` and a fall back to its SABR path; and a `{kind: "wall"}` report when its own
`/player` hits the wall.

## Attribution

The two techniques (plain-URL clients with a wall-aware fallback, and the integrity-token size
heuristic) and the numbers behind them (client ids and versions, 7-day visitor identity, at most
2 rerolls per 6 h, `min(1800, 60·2^n)` pause, 90 s walled-video memo, 6 h SABR preference,
64/65-byte trusted band) come from TubeHaus, whose server is AGPL-3.0:
`server/parts/engine.py`, `engine_video.py`, `warp.py` and `server/sabr/botguard.mjs`.
The code here is a new implementation in TypeScript written from those behaviours, not a copy;
the source files credit it where each policy appears. Materialious is AGPL-3.0 as well.
