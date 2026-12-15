# Subscribed channel order

How the channels a user follows are ordered wherever they are listed: the
Subscriptions avatar strip, the Channels list, the desktop rail, the TV strip
and the TV channel grid, the classic management list. Reference implementation:
`orderChannels` in `materialious/src/lib/feed/engine/rank.ts`; the native Android
port reproduces it from this page and the vectors `vectors/subs-order-*.json`
(kind `channelOrder`). Part of the Home feed engine, see `home-feed-engine.md`
for the profile, `decay`, `round6`, `channelView`, `affinityNorm` and
`meanCtr` used below.

## Research

- YouTube offers Most relevant (default), New activity and A-Z for the full
  subscription list; New activity puts channels with new uploads first, and the
  sort is account-wide ([ghacks](https://www.ghacks.net/?p=96837),
  [Texags thread](https://texags.com/forums/30/topics/3613754)). YouTube's
  relevance is opaque and users complain it does not follow how often they
  watch ([Roku community](https://community.roku.com/t5/Roku-setup/YouTube-subscriptions-are-no-longer-alphabetical/m-p/1030665));
  Social Media Today reports it uses watch frequency and recent interaction
  ([article](https://www.socialmediatoday.com/news/youtube-subscription-sorting-improved-upload-flow-members-only/713395/)).
  The sort control is missing on TV ([Android Authority](https://www.androidauthority.com/youtube-subscriptions-you-tab-ui-swap-3619647/)).
  Unseen state is a dot per channel; its exact rules are not documented.
- Twitch Following: live channels first, then offline ones by the number of
  new videos ([recommendations notice](https://legal.twitch.com/en/legal/recommendations-on-twitch/)).
  Signals: live now, unseen new content.
- Spotify Your Library: Recents (played and new episodes), Recently added,
  Alphabetical, Creator, and up to 4 pins on top ([support](https://support.spotify.com/us/article/sort-and-filter/),
  [community](https://community.spotify.com/t5/Your-Library/New-Your-Library-view-iOS-amp-Android/m-p/5196163)).
  Signals: last play, pins, new episodes.
- Apple TV / Netflix favourites: no documented order was found; both are
  pin or manual lists. Not used.
- Take-aways: every platform pairs a "new activity" order with an explicit
  priority (pin, favourite) and keeps A-Z as an escape hatch; none documents a
  learned score, and the learned one (YouTube) is the one users distrust. So
  the relevance order here is transparent: user priority first, then decayed
  engagement, with unseen uploads as a small boost.

## Inputs

```
orderChannels(channels, profile, now, mode) -> channelId[]
channels[i] = { id, name, latestMs | null, unseen }
mode        = 'relevant' | 'new' | 'name'
```

- `latestMs`: publication time (ms) of the channel's newest upload the client
  knows about. The web keeps the maximum per channel from every feed it loads
  (`channelLatest`, seconds); null when unknown.
- `unseen`: the channel has an upload from the last 2 days newer than the time
  its page was last opened (`uploadsSeen`). This is the dot in the strip
  (`channelsWithNewVideos`); a port uses its own equivalent.
- `profile` and `now` as in the Home engine. No clock, no randomness.

The result contains every input channel once.

## Modes

**Name (A-Z)**: key `(fold(name), name, id)`, each compared by UTF-16 code unit
(`String.compareTo` in Kotlin, never a locale collator). `fold` is the engine's
fold (NFD, drop `\p{M}`, lower case), so "Eden", "eden" and "Eden" with an acute
accent sort together; the raw name then the id break the remaining ties.

**New activity**: unseen channels first; within each group newest `latestMs`
first, unknown last (`-1`); ties by the name key above.

**Most relevant** (default):

```
tier   = priority: more 0, normal 1, less 2, never 3     (priorityOf)
ctrF   = clamp(((clicks+1)/(impressions+5)) / meanCtr, 0.2, 1.25)
boost  = unseen ? 0.2 * freshness(latestMs) : 0
score  = round6(affinityNorm(channelView(profile, id, now)) * ctrF + boost)
order  = tier asc, score desc, latestMs desc (unknown last), name key
```

`freshness` is the ranker's: unknown 0.35, else `max(0.05, 0.5^(ageDays/3))`.
Affinity is the Home engine's (decay half-life 90 days over watches, likes
counted twice, completion-weighted); `ctrF` is the same click-through factor the
ranker uses, so a channel shown often and never opened sinks the way its videos
do on Home. Constant: `SUBS_UNSEEN_BOOST = 0.2` in `constants.ts`.

Properties the vectors pin down:

- Cold start (no engagement anywhere) gives score 0 for everyone except the
  unseen boost, so the order equals New activity; it is never alphabetic.
- A fresh unseen upload (boost up to 0.2) lifts a lightly engaged channel past
  slightly more engaged ones but not past a favourite (affinity near 0.7+).
- The priority tier is strict: a heavily watched `less` channel stays under an
  unwatched `normal` one; `never` channels are last, not hidden.
- Channel groups do not take part; the user's explicit priority already is the
  pin.

## Where it applies

Default for every listing; the choice (`subscriptionsOrder`:
`relevant`, `new`, `name`) is a synced setting through the keyValue rows
(`persistedStoreKeys`, which is also the server allowlist), so it follows the
account across devices. The full lists (newui Channels, TV channel grid) offer
the three orders; the strips and the rail follow the saved one.

## Vectors

`vectors/subs-order-*.json`, kind `channelOrder`, input `{profile, channels,
now, mode}`, expected `{ids}` (exact match): `cold-start`, `new-activity`,
`name`, `ties`, `priority-tiers`, `decay-boundary`, `unseen-boost`,
`ctr-demotion`, `many` (60 channels). Regenerate with the command in
`home-feed-engine.md`; test `test/subscriptions-order.test.ts` checks the web
wiring, `test/feed-engine.test.ts` runs every vector.
