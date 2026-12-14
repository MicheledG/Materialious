# Live session on the Samsung QE50Q60T, 2026-12-14

Real TV (Tizen 5.5, Chromium 69, 1920x1080), driven with the remote through Home
Assistant and seen through the debug beacon. Screenshots are DOM renders (html2canvas,
foreignObject): thumbnails and video frames come out blank, layout and text are real.
Images live outside git under `/tmp/tvlive/before` and `/tmp/tvlive/after`.

## How the TV was seen

The remote inspector did not work: `sdb shell 0 debug MaTeRioU5s.MateRial` (plain, with a
300 s timeout, and redirected to a file from `cmd.exe`) returns nothing, and a scan of the
TV's open ports finds no DevTools endpoint (the one open high port answers as AirPlay).
The Developer Mode host IP on the TV was not readable from here: the owner should check it
is this PC's LAN address, 192.168.1.17.

So the debug beacon (`scripts/tizenBeacon.mjs`, built with `TIZEN_DEBUG_BEACON=1`) was
extended. The page polls the listener (`scripts/tizenBeaconListener.mjs`, bound to the LAN
address only, port 6769) once a second for a command and answers with:

- `dump`: the focused element, every scrollable box with its scroll offsets, text smaller
  than 20 px and text outside the 5% safe area (cards scrolled out of a row are ignored);
- `shot`: a JPEG render of the DOM;
- `eval`: a script run on the TV, answered through `console.warn`.

`curl 'http://192.168.1.17:6769/queue?op=both&name=home'` queues one; the files land in
`/tmp/tvlive/shots`. Keys go through `remote.send_command` (volume and mute refused).
Debug builds only: the clean build has no beacon and no address.

## Findings

| # | Screen | Finding | State |
|---|--------|---------|-------|
| 1 | Watch | Nothing played: every manifest and segment request to the backend proxy answered 401. The file:// app has no cookie, and the Shaka bearer filter was Android-only. | Fixed: `sessionInput()` uses `sessionIsBearer()`. Playback verified live (720p, captions, seek). |
| 2 | Home, Subscriptions | Every subscription-feed card opened the Shorts player, a three-hour stream included: Invidious tags every feed item `shortVideo`. | Fixed in `tv/items.ts`: the length decides. Test added. |
| 3 | Home | Related-video shelves ("Perché hai guardato") showed English ages ("3mo ago", "7d ago") next to Italian ones. | Fixed: the server's English text is parsed and worded again. Test added. |
| 4 | Card menu | Unreachable with the TV's remote through HA: a held OK arrives as one press and one release, so the 550 ms repeat rule never fired. | Fixed: key-up after a long hold opens the menu; Info and Tools are registered and open it. Menu verified live through a synthetic key event (the Info key itself never reached the page through HA). |
| 5 | Settings, Link a phone | The pairing panel drew over the rail icons and the title ran into the code. | Panel now covers the rail. Title/code overlap in the render is unverified (the 150 px code sits ~60 px above its layout box in the render; layout numbers show no overlap). |
| 6 | Settings | Closing the pairing or PIN panel left focus on the page: nothing highlighted until the next key. | Fixed: focus returns to the first setting. Verified live. |
| 7 | Watch | The TV's font rises above the 1.15 line box of the 48 px title and the clip cut the capitals. | Padding added with a matching negative margin. Live check pending a video load (budget). |
| 8 | Channel | A card with views but no age showed `Name ·` and nothing after the dot. | Fixed in `Card.svelte`. |
| 9 | Library | History tab says "Ancora niente qui" after four videos were watched on the TV, while Home has a Continue row. | Open. `getWatchHistory` returns nothing on the TV; not investigated. |
| 10 | Watch | After about 90 s of a 3-hour stream the page stopped beaconing twice; the app had to be relaunched. Not reproduced under control. | Open. |
| 11 | Web, new interface | A fresh sign-in sends about 50 `GET /api/user/keyValue` in 15 s (one per persisted store) and writes `advancedTheming` and `subtitleSettings` as a new device. | Open, reported for the web side. |

Checked and fine: Home shelves from the engine, focus ring and scroll following focus on
every row, Subscriptions chips and grid, Search (on-screen keyboard, live suggestions and
results), Watch controls, seek, quality menu, captions menu, up-next drawer, Back
(drawer, then controls, then Home), Library tabs, Settings list, channel page, remote
pairing code. Shorts are hidden by the account's own setting, so the Shorts player was
not walked. Text on every screen is at least 26 px.

## YouTube load budget

Five video loads in the first 50 minutes (the limit is four an hour): one was a
mis-navigation after a relaunch put focus on a card. No loop, no further loads until the
hour had passed.
