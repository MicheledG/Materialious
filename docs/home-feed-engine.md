# Home feed engine

A deterministic, client-side recommender for the Home feed. The reference
implementation is `materialious/src/lib/feed/engine/` (TypeScript). The native
Android app ports it to Kotlin and must produce the same output: the golden
vectors in `materialious/src/lib/feed/engine/vectors/*.json` are run by both
test suites. Constants live in `constants.ts`; every number below is copied
from there.

The engine runs on the client because accounts are end to end encrypted. The
profile is a single JSON blob stored through the synced keyValue mechanism
(encrypted with the master key); the server never sees it in plaintext.

## Modules

| File | Role |
|---|---|
| `constants.ts` | every tunable |
| `topics.ts` | tokenizer, stopwords, bigrams, idf, Jaccard |
| `profile.ts` | data model, prefs, merge, trim, serializer, chunking |
| `signals.ts` | watch / like / click / impression to profile updates |
| `takeout.ts` | Google Takeout parsers, seed builder, zip reader |
| `rank.ts` | filters, relevance score, MMR selection |
| `shelves.ts` | sections (continue, forYou, because, digest, group, explore) |
| `runVector.ts` | runs one vector case; shared by the generator and the tests |
| `vectors/generate.ts` | regenerates the vectors from scenarios (TypeScript only) |

## Determinism rules

1. No clock, no randomness: `now` (ms since epoch, integer) is always an input.
2. Order of evaluation never depends on object key order or hash order: where
   a loop walks a map it walks keys sorted by UTF-16 code unit (`String.compareTo`
   in Kotlin). Candidate input order is only used to resolve duplicates.
3. Every comparison tie is broken by `videoId` ascending (code unit order).
4. Floating point: `round6(x) = floor(x * 1e6 + 0.5) / 1e6` is applied to the
   relevance score, to `lambda` and to every MMR value before it is compared.
   Stored profile numbers use `r3(x) = floor(x * 1000 + 0.5) / 1000`.
   Decay is `0.5 ^ (ageMs / (halfLifeDays * 86400000))` (`pow`); `exp`/`ln`
   appear only in the idf table. Ports may differ from V8 by 1 ulp; the vectors
   are built so no ordering depends on that, and tests compare numbers with a
   tolerance of `1e-5` while order, ids and reason strings match exactly.
5. Text is folded with Unicode NFD, combining marks `\p{M}` removed, then
   lower-cased. Words are maximal runs of `\p{L}\p{N}`.
6. Serialized JSON (`canonicalJson`): object keys sorted by code unit, no
   whitespace, every character above U+007F written as `\uXXXX` (lowercase hex).

## Profile

```
Profile  { v: 1, channels, topics, prefs }
channels : channelId -> deviceId -> ChannelEntry
ChannelEntry = [n, c, l, lastWatchedDay, updatedAtMin, impressions, clicks]
topics   : token -> deviceId -> [weight, updatedAtMin]
Reg<T>   = [value, writtenAtMs]
prefs {
  priority:      channelId -> Reg<'more'|'normal'|'less'|'never'>
  groups:        groupId   -> Reg<{name, channelIds[]} | null>   (null = deleted)
  discovery:     Reg<0..100> | null           (default 30 when null)
  follow, block: phrase    -> Reg<boolean>     (phrase = words joined by one space)
  hiddenVideos, hiddenChannels: id -> Reg<boolean>
}
```

- `n` decayed watch count, `c` decayed sum of completion, `l` decayed likes.
  `lastWatchedDay` is days since epoch, `updatedAtMin` minutes since epoch.
  `n, c, l` are as of `updatedAtMin`; to read them at `now`, multiply by
  `decay(now - updatedAtMin * 60000)` (half-life 90 days).
- A device writes only its own entry. The device id is a short random string
  per install; the Takeout import writes the reserved device `tk`.
- Reading a channel (`channelView`) sums the decayed `n, c, l` over devices and
  the raw impressions and clicks over devices.
- `affinityRaw = n * (0.5 + 0.5 * avg) + 2 * l` with `avg = min(1, c / n)`
  (0 when `n = 0`); `affinityNorm = raw / (raw + 3)`; 0 when `n <= 0 and l <= 0`.
- `meanCtr = (sum clicks + 1) / (sum impressions + 5)` over all channels.
- Topic weight at `now` = sum over devices of `w * decay(now - u * 60000)`.

### Multi-device merge (`mergeProfiles`)

Commutative, associative, idempotent.
- Channel entry per (channel, device): the entry with the larger
  `updatedAtMin` supplies fields 0..4 (tie: larger canonical JSON); impressions
  and clicks are the max of both sides (G-counters, nothing is lost when two
  devices count concurrently, because each only increments its own entry).
- Topic entry per (token, device): larger `updatedAtMin` wins (tie: larger JSON).
- Every `Reg`: larger timestamp wins (tie: larger canonical JSON of the value).

### Size budget and storage

`serializeProfile(profile, now)`: keep the top 500 channels (by `affinityRaw`
at `now`, then impressions + clicks, then id) and the top 300 topics (by
decayed weight, then token); if the canonical JSON is longer than 60 000
characters, shrink both limits by 10 % (floor) and repeat. Result: well under
64 KB (about 75 bytes per single-device channel).

The server limits one keyValue row to 3000 cipher characters, so the blob is
split into 2000-character chunks (the JSON is ASCII, so characters are bytes):
rows `feedProfile.0 .. feedProfile.N-1` plus `feedProfile.n` holding `N`.
(`splitChunks` / `joinChunks`; the wiring to the keyValue API is the UI
branch's job.) Readers merge the stored blob into the local profile with
`mergeProfiles` before writing back.

## Signals (`signals.ts`)

- Watch: `completion = min(1, watched / duration)`. Ignored when `watched < 10`
  seconds, `duration <= 0` or the channel id is empty. Effect on the device's
  entry: decay existing `n, c, l` to `now`, then `n += 1`, `c += completion`,
  `lastWatchedDay = max(old, floor(now / 86400000))`, `updatedAt = floor(now/60000)`.
  Every title token gets `weight += completion` (decay applied first).
- Like: `l += 1`; every title token `+= 1`.
- Click: `clicks += 1`. Impression: `impressions += 1` per counted card.
- Impression rule (`ImpressionTracker`): a card counts when visible >= 50 %
  continuously for >= 1000 ms, once per video per session. The UI calls
  `report(videoId, ratio, nowMs)` on every visibility change and on a ~250 ms
  tick while the card is visible.

## Topics (`topics.ts`)

Tokenizer: fold the text (rule 5), take words, drop words shorter than 3
characters, all-digit words and stopwords. Output: unigrams in order of first
appearance (unique), then bigrams, capped at 12 entries. A bigram is the pair
of two kept words that are adjacent in the original word sequence (a dropped
word between them breaks adjacency) and it is emitted only when it is in the
known-bigram set. The set is: for a Takeout import, pairs that occur in at
least 3 titles; at runtime, every token containing a space already stored in
the profile. Stopword lists (English + Italian) are in `topics.ts` and are
folded the same way; a port copies them verbatim.

User phrases (follow / block) are normalised with `words(text).join(' ')`
(stopwords and short words kept) and match a candidate when the candidate's
`words(title + ' ' + keywords)` joined by single spaces contains the phrase
surrounded by spaces (whole words).

idf over a batch of `M` candidates: `ln(1 + M / (1 + df)) / ln(1 + M)`.

## Takeout import (`takeout.ts`)

Pure parsers over text; a zip reader on top.

- `watch-history.json`: array of `{header, title, titleUrl, subtitles[0]{name,url},
  time, details}`. Skipped: `header == "YouTube Music"`, any `details[].name`
  containing "Google Ads", `titleUrl` containing `/shorts/` or without `v=<11
  chars>`, no `/channel/UC...` in `subtitles[0].url` (removed videos), unparsable
  `time`, empty title or a title that is a URL. The leading verb is removed:
  a known one (Watched, Hai guardato, Visto, Has visto, Vous avez regarde,
  Angesehen, Viewed) or, for an unknown locale, a first word shared by >= 90 %
  of entries and >= 90 % of the (>= 3) distinct channels.
- `subscriptions.csv`: each row is searched for a cell matching `^UC[\w-]{22}$`
  (or a `/channel/UC...` URL); title = last cell that is not an id or URL. Headers
  of any locale are skipped because they contain no id. Duplicates dropped.
- Liked videos CSV: a row is accepted when a cell is a watch URL, or an 11
  character `[\w-]` cell that is not a date. A date-looking cell (`^\d{4}-\d\d-\d\d`)
  gives the like time, otherwise null. Handles the current two-column layout,
  older timestamp headers, headerless lists of ids or URLs, any locale.
- CSV is RFC 4180 (quotes, doubled quotes, CRLF, BOM).
- Seed (`buildTakeoutSeed(files, now)`): history sorted by (time, videoId); each
  entry weighs `f = decay(now - time)` and an assumed completion of 0.7, so the
  channel gets `n += f`, `c += 0.7 f`, `lastWatchedDay = max`; title tokens get
  `+= 0.7 f`. Each liked video found in the history adds `l += decay(now - likedAt
  or watchTime)` to its channel and `+= f` to its tokens. Everything is stored
  under device `tk` with `updatedAt = now`. `applyTakeoutSeed` deletes the old
  `tk` entries first, so re-importing is idempotent. Output also lists the
  subscribed channel ids and the liked video ids (for the caller to resolve).
- Zip: `listZip` reads the central directory (no zip64, no encryption);
  `classifyTakeoutPath` picks the three files by folder and file name in English
  and Italian (`history|cronologia/*.json` except search, `subscriptions|iscrizioni*.csv`,
  `playlists|playlist|elenchi/*liked|piaciut|gradit|gust|aime|favoris|gefallen*.csv`);
  stored and deflate entries are read; deflate uses the platform
  `DecompressionStream('deflate-raw')` (browsers, Node 18+). Only the three files
  are inflated, never the rest of the archive.

## Ranker (`rank.ts`)

Candidate: `{videoId, title, channelId, publishedMs|null, lengthSeconds, isLive,
isShort, source, seedVideoId?, keywords?}`. Sources: `subscription`,
`takeoutChannel`, `relatedRecent`, `relatedLiked`, `trending`, `popular`.
The first two form the **main** pool, the others the **explore** pool.

### Filters (`filterCandidates`)

Duplicates collapse to the copy with the earliest source in the order above
(first in input among equals). Then drop: Shorts, hidden videos, hidden
channels, channels with priority `never`, videos watched >= 90 % (input
`progress[videoId]`), videos matching a block phrase (title + keywords), and,
when `groupId` names an existing group, channels outside it.

### Relevance

```
affinity   = BASE[source] + 0.85 * affinityNorm(channel)
BASE       = subscription .15, takeoutChannel .10, others .30
ctr        = (clicks + 1) / (impressions + 5)
ctrFactor  = clamp(ctr / meanCtr, 0.2, 1.25)
s          = sum over candidate tokens in profile topics of (w / wmax) * idf   (tokens sorted)
topicSim   = s / (s + 1)            topicBoost = 1 + 0.5 * topicSim
freshness  = unknown date: 0.35; else max(0.05, 0.5 ^ (ageDays / 3))
priority   = more 1.6, normal 1, less 0.4
follow     = 1.5 when a follow phrase matches, else 1
source     = subscription 1, takeoutChannel .9, relatedRecent/Liked .8, trending .5, popular .4
rel        = round6(affinity * ctrFactor * topicBoost * freshness * priority * follow * source)
```

Why the CTR term fixes a flood: a channel shown 200 times and clicked twice has
`ctr = 3/205 = 0.015`, far under the mean, so its factor is the 0.2 floor and
all its videos fall to a fifth of their score.

### Selection (MMR with a pool schedule)

`discovery` (0..100, default from the profile) gives
`lambda = round6(0.85 - 0.003 * discovery)` (0.85 .. 0.55) and the explore
share. Keep the best 300 by `rel` (ties: id). With `discovery = 0` the explore
pool is empty (if the main pool is also empty, everything is main). Each pool's
scores are divided by the pool's maximum (`relN`).

For slot `i` (0-based) with `p = discovery * 5` (permille), the slot belongs to
the explore pool iff `floor((i+1) * p / 1000) > floor(i * p / 1000)` (integers):
0 -> 0 %, 50 -> 25 %, 100 -> 50 %. The preferred pool is tried first, the other
as fallback. Within a pool pick the candidate with the highest
`round6(lambda * relN - (1 - lambda) * maxSim)`, where `maxSim` is the maximum
over already selected items of `1.0` (same channel) or the Jaccard similarity of
the two token lists; ties: higher `rel`, then id.

Hard rules, relaxed in three passes (strict, then allow back to back same
channel, then allow more than 2 per channel): at most 2 per channel within the
first 20 slots; no two consecutive items of the same channel; at most 1 live
item in the whole list (never relaxed). The list stops at `limit` (default 100)
or when nothing is left.

### Reason codes

Checked in order: `followTopic:<phrase>` when a follow phrase matched;
`topic:<token>` for an explore-pool candidate without a seed whose `topicSim >=
0.5` (token with the largest `w/wmax * idf`, ties alphabetical);
`subscribed`; `takeoutChannel`; `trending`; `explore` (popular, or related with
no seed); `because:<seedVideoId>`. `continue` is used only by the Continue shelf.

## Shelves (`shelves.ts`)

`buildFeed(candidates, profile, ctx)` returns an ordered list of sections, each
`{kind, items[{videoId, channelId, reason, score}]}`:

1. `continue`: input `partial[]` with progress in [0.05, 0.9), newest `at` first,
   at most 10, never-priority channels and (in group mode) outside-group
   channels removed. Their ids are removed from the candidates.
2. Group mode (`groupId` set): rank only that group's channels and return
   `continue` plus one `group` section. Nothing else.
3. `digest`: after the filters, a channel with >= 6 uploads published in the
   last 7 days, priority not `more`, and `ctr < meanCtr` becomes one section
   (`channelId`), newest first, at most 12 items; those videos leave the ranking.
4. `forYou`: the ranked list.
5. `because`: from `recentWatches` with completion >= 0.5, newest first; a seed
   gets a shelf (`seed {videoId, title}`) when >= 3 ranked items carry
   `because:<seed>`; at most 2 shelves, 8 items each; those items leave `forYou`.
6. `explore`: when `discovery >= 50`, the first 8 ranked explore-pool items with
   reason `explore` or `trending`, if there are at least 4; they leave `forYou`.

Section order in the output: continue, forYou, because, digest, explore (or
continue, group).

## Golden vectors

One file per case: `{name, description, case: {kind, input}, expected}`.

| kind | input | expected |
|---|---|---|
| `rank` | `{profile, candidates, options}` | `{items: RankedItem[]}` |
| `feed` | `{profile, candidates, ctx}` | `{sections: Section[]}` |
| `merge` | `{a, b}` | `{merged: Profile}` |
| `takeout` | `{now, files: {watchHistory?, subscriptions?, liked?}}` | seed `{profile, subscribedChannelIds, likedVideoIds, stats}` |
| `tokenize` | `{texts[], corpus?[]}` (corpus feeds the frequent-bigram set) | `{tokens: string[][]}` |
| `signals` | `{profile?, events[]}` (watch, like, click, impressions) | `{profile}` |

Comparison: ids, reasons, kinds, array order and object keys match exactly;
numbers match within `1e-5`. Vectors: dazn-flood-rank, dazn-flood-feed,
priority-more-less-never, group-filter, discovery-0, discovery-50,
discovery-100, blocked-topic, followed-topic, hard-rules, because-and-continue,
takeout-english, takeout-italian-older-layout, cold-start-takeout,
multi-device-merge, signals-accumulation, tokenizer.

Regenerate after an intentional spec change:
`cd materialious && node --import ./test/typescript-source.mjs src/lib/feed/engine/vectors/generate.ts && npx prettier --write src/lib/feed/engine`
and review the JSON diff: it is the contract the Kotlin port must match.
Tests: `node --import ./test/typescript-source.mjs --test test/feed-engine.test.ts`.
