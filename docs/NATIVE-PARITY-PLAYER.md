# Native player: parity with the official YouTube Android app

Scope: `android-native/feature/player` and `app/.../ui/Watch.kt`. Reference is the YouTube app on a phone as of late 2026, from the maintainers' knowledge of it; the "ours" column was read from the code and checked on the emulator where noted.

Status: **same** (matches), **differs** (exists, behaves differently), **missing**, **n/a** (YouTube does not do it, so we do not either), **won't** (decided against).

## Audit (first pass, before any fix)

| # | Behaviour in the YouTube app | Ours | Status |
|---|---|---|---|
| 1 | Portrait: 16:9 box on top; 4:3 is pillarboxed inside it; vertical videos get a taller box (about 4:5) | Always 16:9 box | differs |
| 2 | Fullscreen fits the video (letterbox for 4:3, 21:9, vertical), never stretched | Fit through `resizeWithContentScale` | same |
| 3 | Fullscreen pinch-out snaps to "fill" (crop), pinch-in back to original; a brief chip says "Zoomed to fill" / "Original" | Snaps, no chip, applies in portrait too | differs |
| 4 | Pinch-out in portrait enters fullscreen | Nothing | missing |
| 5 | Vertical video: fullscreen button keeps portrait and hides the chrome instead of rotating to a tiny landscape picture | Forces landscape | differs |
| 6 | Double tap left/right: 10 s seek with a half-screen ripple and "10 seconds" label; more taps within about a second add up (20, 30, ...) | Seeks 10 s, small badge "+10 s", no accumulation, no ripple | differs |
| 7 | Swipe up on the video enters fullscreen, swipe down leaves it | Nothing | missing |
| 8 | Swipe down in portrait minimises into the mini player | Nothing | missing (big) |
| 9 | Auto-rotate with the sensor into fullscreen, back to portrait when upright | `FullscreenPolicy` + sensor listener | same |
| 10 | Controls hide after about 3 s while playing; tap toggles; stay while paused or a sheet is open | 3.5 s, tap toggles, same rules; hard cut, no fade | differs (fade) |
| 11 | Seek bar scrub shows the time (and chapter title) over the thumb, big in fullscreen | Slider only; time text shows the old position until release | missing |
| 12 | Chapter markers on the seek bar | Gaps drawn in the track | same |
| 13 | Thin progress line stays at the bottom when the controls hide | Nothing | missing |
| 14 | Mini player after leaving the watch page: drag, swipe to dismiss, tap to expand | Leaving stops the video | missing (big) |
| 15 | Picture in picture on home, aspect of the video | On home, fixed 16:9 | differs (aspect) |
| 16 | Background audio, media notification, lock screen controls | `PlaybackService` + MediaSession | same |
| 17 | Notification shows title, channel and thumbnail | Title only | differs |
| 18 | Settings, quality, captions, speed in a bottom sheet | `SettingsSheet` | same |
| 19 | Long press plays at 2x until release, chip shows the speed | 2x, chip "2x" | same |
| 20 | End of video: "Up next" with a 5 s countdown ring and Cancel when autoplay is on | Opens the next video at once | differs |
| 21 | Resume position from history | `resumeMillis` | same |
| 22 | Volume and brightness swipes | none | n/a (keep it that way) |
| 23 | Screen stays on while playing | Nothing sets it; the screen times out during long playback | missing |
| 24 | Audio focus and ducking | Media3 `handleAudioFocus = true` | same |
| 25 | Headphones unplugged pauses | `setHandleAudioBecomingNoisy(true)` | same |
| 26 | Centre buttons: previous, play/pause, next | Previous chapter, back 10, play, forward 10, next chapter | differs (kept: accessible seek alternatives) |
| 27 | Labels and descriptions localised | English hard-coded in `PlayerContent` | differs |

## Status after the work

Filled in at the end of the run; see the section below.
