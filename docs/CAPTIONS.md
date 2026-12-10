# Captions

## Source and format

- YouTube.js backend: each track's `baseUrl` from the player response (`/api/timedtext`). Today it is requested as `fmt=vtt`. Automatic (speech recognition) tracks are requested as `fmt=json3` instead, because only timed text carries per-word offsets (`segs[].tOffsetMs`); `fmt=srv3` is parsed too.
- Invidious / companion backend: `/api/v1/captions/<id>` serves WebVTT cues without word timings, so every track there keeps cue display.
- Uploaded (manual) tracks always use cue display (`media-captions`).

## Rolling display

`src/lib/player/timedText.ts` flattens an automatic track to words with absolute times. `src/lib/player/captionRoll.ts` breaks them into lines of at most N characters (N from the caption box width and the font size), and `rollAt(lines, time)` returns at most two rows: the previous line and the current line with only the words already spoken. A line is dropped 1.6 s after its last word; a previous line is kept only when speech continued within 2.5 s. Rows are keyed by line index, so a kept line moves up instead of being redrawn. The rolling rows use the same box, CSS variables (size, colour, background, shadow, font, alignment) as cue captions.

## Caption rules (keyValue `captionRules`)

Synced per account like every other setting; the native app must read and write the same key and shape.

```json
{
  "v": 1,
  "rules": [
    { "match": "it", "action": "off" },
    { "match": "*", "action": "uploaded", "lang": "en" }
  ]
}
```

- `match`: language spoken in the video (ISO 639-1, lowercase primary subtag) or `*`. The spoken language is the language of the video's automatic track; with no automatic track and a single track, that track's language; otherwise unknown, which only `*` matches.
- `action`:
  - `off`: no captions.
  - `uploaded`: caption in `lang`, an uploaded track first, the automatic one if there is none.
  - `auto`: caption in `lang`, the automatic track first, the uploaded one if there is none.
  - `translate`: a caption in `lang` if one exists, else machine translation (`tlang=<lang>`) of the automatic track (or the first track).
- `lang`: required unless `action` is `off`.
- First matching rule wins. No match, or nothing the rule asks for: no captions.
- The list above is the default. An unreadable stored value reads as the default.
- Applied once when a video loads; choosing a track in the player afterwards overrides it for that video only.
- The older `CCByDefault` and `defaultSubtitleLanguage` keys are no longer read by the web player.
