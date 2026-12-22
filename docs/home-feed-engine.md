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
| `takeout.ts` | Google Takeout parsers (JSON, CSV), seed builder, zip reader |
| `htmlHistory.ts` | streaming reader for the HTML history files, localized dates and verbs |
| `rank.ts` | filters, relevance score, MMR selection |
| `shelves.ts` | sections (continue, forYou, because, digest, group, explore) |
| `home.ts` | how the sources become the page: candidates, sections, the phone's blocks, the TV's rows |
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
Profile  { v: 1, epoch?, seeded?, channels, topics, prefs }
channels : channelId -> deviceId -> ChannelEntry
ChannelEntry = [n, c, l, lastWatchedDay, updatedAtMin, impressions, clicks]
topics   : token -> deviceId -> TopicEntry
TopicEntry = [weight, updatedAtMin, videos, ...channelHashes]   (<= 2 hashes)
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
  (0 when `n = 0`); `affinityNorm = raw / (raw + 8)`; 0 when `n <= 0 and l <= 0`.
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
- Reset epoch: `Profile.epoch` is a millisecond timestamp, absent (and not
  serialized) when 0. The merged epoch is the larger of the two. A side whose
  epoch is lower than the merged one contributes no `channels` and no `topics`
  (its counters, even newer ones, are dropped); prefs always merge by their own
  timestamps. `resetLearning(p, now)` empties `channels` and `topics`, keeps the
  prefs and sets `epoch = max(now, p.epoch + 1)`. The profile version stays 1:
  an older reader ignores the field and merely cannot propagate a reset.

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
- Not interested (`recordNotInterested`): the video is hidden (`hiddenVideos`);
  the channel's priority steps down, `normal` or `more` to `less`, and `less` (a
  second one) to `never`, which stays `never`; every title token (title and
  keywords, known bigrams) that already exists in `topics` gets
  `weight -= max(0.5, 25 % of its weight over all devices)` on the device that pressed it (tokens the profile has never
  seen are left alone). Topic weights read as 0 when their sum is not positive.
  Without a channel id only the video and the topics are touched.
- Don't recommend channel (`recordDontRecommend`): priority `never` and
  `hiddenChannels` true, at once. Resetting the hidden channels sets a `never`
  priority of those channels back to `normal`.
- Both are `prefs` registers and topic entries, so they sync encrypted with the
  rest of the profile. Vectors: `not-interested-two-make-never`,
  `not-interested-topics-down`, `not-interested-feed-effect` (signal events
  `notInterested {dev, now, videoId, channelId, title}` and `dontRecommend {now,
  channelId}`).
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

## Takeout import (`takeout.ts`, `htmlHistory.ts`)

Pure parsers over text or byte streams; a zip reader on top. Takeout exists in
JSON and HTML flavours, in the account's locale.

### Watch and search history, JSON

Array of `{header, title, titleUrl, subtitles[0]{name,url}, time, details}`.
Skipped (counted by reason): `header == "YouTube Music"` (`music`), any
a non-empty `details` array (`ad`: ad impressions carry "From Google Ads"), `titleUrl` with `/shorts/`
(`shorts`) or `/post/` (`post`), no `v=<11 chars>` or unparsable `time`
(`other`), no `/channel/UC...` in `subtitles[0].url` or an empty / URL title
(`removed`). A `titleUrl` with `search_query=` is a search entry (the query is
the decoded parameter). The leading verb is removed: a known one (see below) or,
for an unknown locale, a first word shared by >= 90 % of entries and >= 90 % of
the (>= 3) distinct channels.

### Watch and search history, HTML

Each entry is a block starting at `class="outer-cell`. The reader cuts the text
into blocks as it arrives (`BlockSplitter`, any chunking gives the same result)
and parses each block alone; there is no DOM and no regex over the document. A
block holds a header (`<p class="mdl-typography--title">YouTube`), a first
`...body-1">` cell and a caption cell. In the first cell, split on `<br>`:
`<verb> <a href=WATCH>title</a>`, optionally `<a href=/channel/UC..>name</a>`,
optional lines such as "Guardato alle ore 12:22", and the date line. Rules:

- header contains "music" -> skip `music`; a caption with three bold labels
  instead of two (a details line sits between "Products" and "Why am I seeing
  this", whatever its language: "Da Programmi pubblicitari Google", "From Google
  Ads") or containing "Google Ads" -> `ad`.
- no link in the cell -> `removed` if the leading text is a watch verb, else `other`
  (covers "Hai visualizzato un post che non e piu disponibile").
- date: the last `<br>` segment that parses as a date, else `invalid`.
- first link `search_query=` -> search entry (query = link text, entities decoded).
- `/post/` -> `post`; `/shorts/` -> `shorts`; no `v=` id -> `other`; no
  `/channel/UC...` link, or a title that is a URL -> `removed`.
- otherwise a watch entry. Entities (`&#39; &amp; &quot; &#x..; &nbsp; &emsp;`) are decoded.

Verbs (folded: lower case, no accents), used for skip classification and for the
JSON title prefix or suffix: "hai guardato", "watched", "has visto", "has
mirado", "vous avez regarde", "angesehen" (German puts it after the title),
"viewed", "visto"; search: "hai cercato", "searched for", "has buscado", "vous
avez recherche", "gesucht".

Dates (`parseTakeoutDate`): fold the text, find `h:mm[:ss] [am|pm]`; before it a
4-digit year, a month word and a 1-2 digit day (any order, so "13 dic 2026" and
"Dec 13, 2026" both work); month by full word, else 4 then 3 letter prefix over
the IT/EN/ES/FR/DE tables (`gen feb mar apr mag giu lug ago set ott nov dic`,
`ene abr`, `janv fevr avr juil aout`, `mrz okt dez`...). After the time: a zone
abbreviation (UTC GMT CET CEST MEZ MESZ EET EEST WET WEST BST MSK IST JST KST
AEST AEDT EST EDT CST CDT MST MDT PST PDT AKST AKDT HST) or `UTC+1`, `GMT-05:30`,
`+0100`. Unknown abbreviation -> UTC. 12 AM is hour 0, 12 PM hour 12.

### Subscriptions, liked list, CSV

- Subscriptions: each row is searched for a cell matching `^UC[\w-]{22}$` (or a
  `/channel/UC...` URL); title = last cell that is not an id or URL. Headers of
  any locale are skipped because they hold no id. Duplicates dropped.
- Liked videos: a row is accepted when a cell is a watch URL, or an 11
  character `[\w-]` cell that is not a date. A date-looking cell
  (`^\d{4}-\d\d-\d\d`) gives the like time, otherwise null. Current and older
  layouts, headerless lists of ids or URLs, any locale.
- CSV is RFC 4180 (quotes, doubled quotes, CRLF, BOM).

### Seed

`seedFromParsed(parsed, now)`. Watch entries are deduplicated by (videoId, time)
and sorted by (time, videoId). Each weighs `f = decay(now - time)` and an
assumed completion of 0.7: the channel gets `n += f`, `c += 0.7 f`,
`lastWatchedDay = max`; title tokens get `+= 0.7 f`. Each search query adds
`+= 0.3 * decay(now - time)` to its tokens (no channel effect). Each liked video
found in the history adds `l += decay(now - likedAt or watchTime)` to its channel
and `+= f` to its tokens. The frequent-bigram set (>= 3 occurrences) is computed
over titles and queries together. Everything is stored under device `tk` with
`updatedAt = now`. `applyTakeoutSeed` deletes the old `tk` entries first, so
re-importing is idempotent. Output also lists the subscribed channel ids and the
liked video ids (for the caller to resolve), and `stats` (historyEntries,
channels, subscriptions, liked, searches).

### Seed from the app's own history (no Takeout)

For a profile with nothing learned, the app's watch history stands in for a
Takeout, once. `seeded` is the minute (since epoch) it ran; absent means never;
merge takes the max.

- `shouldSeedFromHistory(p)`: `seeded` absent, `epoch` absent or 0, and no
  channels. A reset profile (epoch > 0) is never seeded.
- Caller rule: only when the history is non-empty, and only after the server
  copy of the profile has been merged in (so a second device does not seed over
  a profile another device already learned). An empty history leaves `seeded`
  unset, so a later run with history still seeds.
- `seedFromAppHistory(entries, now)`: drop entries with no channel id or video
  id, keep the 200 most recent (time descending, then videoId ascending), and run
  `seedFromParsed` with no searches, subscriptions or likes. Same decay, same
  0.7 completion, same topics, same device `tk`.
- `applyHistorySeed(p, seed, now)`: `applyTakeoutSeed`, then
  `seeded = max(1, floor(now / 60000))`.
- Vectors: `cold-start-subscriptions-only` (nothing known), `cold-start-app-history`
  (short history), `history-seed-runs-once` (empty run, seed, no second seed),
  `history-seed-skips-reset-profile`.

### Zip

`listZip` reads the central directory (no zip64, no encryption). Files are found
by the shape of their path, in any locale (`classifyTakeoutPath`):

- some folder above the file has "youtube" in its name (`Takeout/YouTube e
  YouTube Music/...`), and the file sits in a subfolder of it;
- `.json` / `.html` there -> `history` (a file named `watch-history.*` ->
  `watchHistory`); the content decides: watch links give watch entries, search
  links give searches; a file with neither contributes nothing;
- `.csv` there -> `csv`: it is the subscriptions when the first column of one of
  its first 3 rows is a channel id; other CSVs are ignored;
- a `.csv` whose file name contains liked / piaciut / gradit / gust / aime /
  favoris / gefallen -> `liked`.

Entries are read as streams (stored, or deflate through the platform
`DecompressionStream('deflate-raw')`); an HTML history is parsed block by block
while it inflates, so a 40 MB file is never held in memory as one string. JSON
history and CSV files are read whole. The seed of the owner's real Italian zip
(37 000 history blocks) is reported by `materialious/scripts/feed-takeout-report.ts`,
which prints aggregates only.

### Damaged copies

`parseProfile` drops a channel entry that is not 7 numbers with whole, non-negative day, minute, impressions and
clicks, and a topic entry whose fields after the weight are not whole numbers: a copy mixed from two writes can be
valid JSON and still hold numbers glued from two entries (one such entry once put the profile's mean click rate at 280).

The rows of the profile are written in one transaction (`POST /api/user/keyValue`, `{rows, remove}`), because two
devices writing row by row left a copy made of both. When the server's rows all decrypt but are not a whole profile, a
device waits 5 seconds and reads again: a copy that changed is left to its writer, one that is whole is merged, one that
is still the same is replaced with the device's own profile, unless that is empty. Refusing to write instead, as the
clients did until 2026-12-22, stops the sync of every device for good. The other guards stay: a failed read or a row
that does not decrypt writes nothing, and so does a result with less than 80 % of the server's channels.

## Ranker (`rank.ts`)

Candidate: `{videoId, title, channelId, publishedMs|null, lengthSeconds, isLive,
isShort, source, seedVideoId?, keywords?, viewCount?}` (`viewCount` is the views, or
the viewers of a live; absent or null when the list does not say). Sources: `subscription`,
`takeoutChannel`, `relatedRecent`, `relatedLiked`, `trending`, `popular`.
The first two form the **main** pool, the others the **explore** pool.

### Filters (`filterCandidates`)

Duplicates collapse to the copy with the earliest source in the order above
(first in input among equals). Then drop: Shorts, hidden videos, hidden
channels, channels with priority `never`, videos watched >= 90 % (input
`progress[videoId]`), videos of a stranger below the discovery floor (next
section), videos matching a block phrase (title + keywords), and, when
`groupId` names an existing group, channels outside it. The filters run before
the idf table is built, so a dropped candidate does not count in `M` or `df`.

### Discovery quality floor

A candidate is a **stranger** when its source is not `subscription` or
`takeoutChannel`, its channel is not in `options.subscribed` (the ids of the
channels the viewer follows; on Home they come from the subscription list and
the authors of the subscription feed), the profile has no `tk` (Takeout) entry
for it and its priority is not `more`. A stranger's candidate is dropped when:

1. `isLive` (a live, a premiere or an upcoming video), whatever its viewers;
2. `viewCount` is unknown or below 1000;
3. it was published less than 24 hours ago and has fewer than 300 views (the
   views rule already covers it; both are kept so the intent is written down);
4. its title is hashtag spam: at least 3 words that are hashtags, or hashtag
   words above 40 % of the words. A word is a run of characters between
   spaces, tabs, line breaks and U+00A0; a hashtag is a word that starts with
   `#` followed by a letter or a digit (`#shorts`, not `C#` or a lone `#`).

Followed and known channels (subscribed, Takeout, More often) are exempt, so a
followed channel's live stays (still at most one live in the list). A channel
pushed to Less often by "Not interested" stays a stranger. A platform that
cannot read view counts must pass them (`HomeItem.viewCount`): an unknown count
drops every stranger.

Vectors: `quality-stranger-live-dropped`, `quality-followed-live-kept`,
`quality-low-views-stranger-dropped`, `quality-hashtag-title-dropped`,
`quality-known-channel-exempt`, `quality-home-floor` (the same through
`assembleHome`, with `HomeInput.subscribed`). Every candidate and home item of
the older vectors gained `viewCount: 50000` so they still pass the floor; the
scores of `home-assembly` and `home-assembly-no-shorts` moved a little because
the stranger's live that used to count in the idf batch no longer does.

### Relevance

```
outside    = source is not `subscription` and the channel is not in options.subscribed
interest   = affinityNorm(channel); when outside, max of it and the evidence below
affinity   = BASE + 0.85 * interest          BASE = .15 inside, .05 outside
ctr        = (clicks + 1) / (impressions + 5)
ctrFactor  = clamp(ctr / meanCtr, 0.2, 1.25)
s          = sum over candidate tokens in profile topics, weak ones left out, of sqrt(w / wmax) * idf   (tokens sorted;
             wmax over the topics that are not weak)
topicSim   = s / (s + 1)            topicBoost = 1 + 0.5 * topicSim
freshness  = unknown date: 0.35; inside max(0.05, 0.5 ^ (ageDays / 3)); outside max(0.2, 0.5 ^ (ageDays / 30))
seen       = 0.6 ^ max(0, options.seen[videoId] - 2)
priority   = more 1.6, normal 1, less 0.4
follow     = 1.5 when a follow phrase matches, else 1
source     = inside 1; outside takeoutChannel .6, relatedRecent/Liked .8, trending .5, popular .4
rel        = round6(affinity * ctrFactor * topicBoost * freshness * seen * priority * follow * source)
```

**A video from outside the subscriptions needs a reason.** Its evidence of interest is the largest of:

- `affinityNorm` of its channel;
- `0.6 * topicSim` (one strong topic is not enough, two are);
- what its title shares with the watched video it is related to (`options.titles[seedVideoId]`): single-word tokens
  in common that are not weak, one gives .35, two or more .55;
- .5 when two or more watched videos lead to it (`seedCount`).

Below `evidenceBar(discovery) = round6(0.3 * min(1, (100 - discovery) / 70))` it is left out: .3 up to the default
discovery of 30, then lower, 0 at 100. A follow phrase, priority `more`, and a list the viewer picked (`options.asked`,
set for a topic chip and a group) need no evidence. Views are never a reason. A `takeoutChannel` upload older than 30
days is left out as well.

**Weak topics** (`isWeakTopic`, list in `topics.ts`) are words of titles and hashtags of Shorts that name no subject
("shorts", "funny", "time", "storia"). They stay in the profile and inside pairs ("max verstappen"), but a topic made
only of weak or stop words neither matches, nor sets `wmax`, nor becomes a chip. A pair is no chip (`isFillerPair`)
when one word contains the other ("gymrat gym") or either is a hashtag of Shorts ("gym viral").

`affinityNorm = raw / (raw + 8)`: with 3 half the subscriptions sat above .5 and only freshness told them apart.


Why the CTR term fixes a flood: a channel shown 200 times and clicked twice has
`ctr = 3/205 = 0.015`, far under the mean, so its factor is the 0.2 floor and
all its videos fall to a fifth of their score.

### Selection (MMR with a pool schedule)

`discovery` (0..100, default from the profile) gives
`lambda = round6(0.85 - 0.003 * discovery)` (0.85 .. 0.55) and the explore
share. The explore pool is every outside candidate, whatever list it came from. Keep the best 600 by `rel` (ties: id). With `discovery = 0` the explore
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
channel, then allow more than 2 per channel; the third pass exists only at
positions 20 and later, where the cap does not apply: inside the first 20 the
cap is never broken and the list ends early instead): at most 2 per channel within the
first 20 slots; no two consecutive items of the same channel; at most 1 live
item, and at most 2 videos of one outside channel, in the whole list (never relaxed). The list stops at `limit` (default 100)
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
1b. Topic mode (`ctx.topic` set, a topic token): only candidates whose tokens
   (`tokenize(title + keywords, knownBigrams(profile))`) contain the token stay; they
   are ranked like a group's and returned as one `group` section with
   `groupId = "topic:<token>"`. Nothing else is returned (no `continue`).
2. Group mode (`groupId` set): rank only that group's channels and return
   `continue` plus one `group` section. Nothing else.
3. `digest`: after the filters, a channel with >= 6 uploads published in the
   last 7 days, priority not `more`, and `ctr < meanCtr` becomes one section
   (`channelId`), newest first, at most 12 items; those videos leave the ranking.
   Cold start: a channel with no impressions yet (`imp = 0`, so its CTR is the
   prior and never below the mean) is digested by volume alone when it has more
   uploads in the window than the per-channel cap (2).
   Overflow: when the ranked list ends shorter than `limit` (the cap stopped it),
   every channel that already holds 2 slots and still has unranked candidates
   sends them to its digest shelf (merged into its existing digest if it has
   one), newest first, at most 12; a channel with a single leftover and no
   digest of its own gets no shelf, and that item waits for a later page.
   Shelf cap: at most 2 digest shelves per page (`DIGEST_MAX_SHELVES`). The qualifying
   channels are ordered by volume (uploads in the window, descending), ties by channel id
   ascending; the first 2 get a shelf. The others get none: their videos stay in the
   ranking, where the per-channel cap (2) lets the rest of them through on later pages.
   The overflow rule above may merge into one of the 2 shelves but never opens a third.
4. `forYou`: the ranked list.
5. `because`: from `recentWatches` with completion >= 0.5, newest first; a seed
   gets a shelf (`seed {videoId, title}`) when >= 3 ranked items carry
   `because:<seed>`; at most 2 shelves, 8 items each; those items leave `forYou`.
6. `explore`: when `discovery >= 50`, the first 8 ranked explore-pool items with
   reason `explore` or `trending`, if there are at least 4; they leave `forYou`.

Section order in the output: continue, forYou, because, digest, explore (or
continue, group).

Page layout (client, `layoutSections`): Continue, the first 8 items of For you
(`HOME_HEAD`), then the shelves (because, digest, explore) in engine order, then the
rest of For you: shelves interleave instead of stacking above the list. The TV shows
For you as its first row and the shelves as the following rows.

## Golden vectors

One file per case: `{name, description, case: {kind, input}, expected}`.

| kind | input | expected |
|---|---|---|
| `rank` | `{profile, candidates, options}` | `{items: RankedItem[]}` |
| `feed` | `{profile, candidates, ctx}` | `{sections: Section[]}` |
| `merge` | `{a, b}` | `{merged: Profile}` |
| `takeout` | `{now, files: {watchHistory?, searchHistory?, subscriptions?, liked?}}` (history is JSON or HTML text) | seed `{profile, subscribedChannelIds, likedVideoIds, stats}` |
| `tokenize` | `{texts[], corpus?[]}` (corpus feeds the frequent-bigram set) | `{tokens: string[][]}` |
| `signals` | `{profile?, events[]}` (watch, like, click, impressions) | `{profile}` |

Comparison: ids, reasons, kinds, array order and object keys match exactly;
numbers match within `1e-5`. Vectors: dazn-flood-rank, dazn-flood-feed,
priority-more-less-never, group-filter, discovery-0, discovery-50,
discovery-100, blocked-topic, followed-topic, hard-rules, because-and-continue,
takeout-english, takeout-italian-older-layout, takeout-italian-html, cold-start-takeout,
multi-device-merge, reset-epoch-wins, reset-epoch-drops-stale-device,
reset-epoch-equal-merges, signals-accumulation, tokenizer.

Regenerate after an intentional spec change:
`cd materialious && node --import ./test/typescript-source.mjs src/lib/feed/engine/vectors/generate.ts && npx prettier --write src/lib/feed/engine`
and review the JSON diff: it is the contract the Kotlin port must match.
Tests: `node --import ./test/typescript-source.mjs --test test/feed-engine.test.ts`.

### Vectors changed or added by the cold-start digest and cap rules

Changed: `cold-start-takeout`, `dazn-flood-feed`, `dazn-flood-rank`, `discovery-0`.
Added: `cold-start-volume-digest`, `cap-prefers-shorter-list`, `cap-overflow-to-digest`.

### Vectors changed or added by the digest shelf cap

Added: `digest-shelf-cap`. Changed: `discovery-0` (its third digest shelf, `chC`, an
overflow shelf, is gone: the page already holds 2). No other vector changed.

### Subscribed channel order

`orderChannels` in `rank.ts` orders the subscribed channel lists from the same profile
views; the full specification and vectors are in `subscriptions-order.md`.

### Topic chips (`chips.ts`)

`topicChips(profile, now, max = 8)`: the topic tokens with weight > 0 at `now`
(`topicWeights`) that are eligible (below). Bigrams (tokens with a space) come first, by weight descending
then token ascending; then unigrams in the same order, skipping any unigram that
is a word of a chosen bigram; at most `max` (CHIP_MAX = 8). `chipLabel(token)`:
each word with its first letter upper-cased.

**Overlap.** A phrase that shares a word with a stronger chosen phrase is skipped, so
one title gives "Fisica Quantistica" and not also "Quantistica Spiegata" (vector
`chips-overlapping-phrases`).

**Eligibility.** A topic is a chip candidate only when `topicSupport` says it was seen
in at least CHIP_MIN_VIDEOS = 3 watched videos from at least CHIP_MIN_CHANNELS = 2
channels. If fewer than CHIP_MIN_TOPICS = 2 topics are eligible, there are no chips
(Home shows only All). One long-titled video therefore never produces chips.

Support lives in the topic entry of each device: `videos` counts the watched videos
that contributed the topic (a watch event, or one Takeout history entry per distinct
video id; likes and searches add weight only), followed by up to
TOPIC_CHANNEL_HASHES = 2 distinct `channelHash` values (FNV-1a 32 bit over the UTF-8
bytes of the channel id, unsigned). Merge keeps the per-device last-writer rule of the
weight. `topicSupport` sums `videos` over devices and counts the union of hashes. An
entry of two numbers is a legacy one (stored before support): it counts `ceil(weight)`
videos (a video adds at most 1 to a weight) and stands for 2 channels, so old profiles
keep their strong chips and lose single-video ones. The next watch on that device turns
the entry into a tracked one starting from that lower bound.

Chip tokens follow the tokenizer: at least 3 characters, never only digits, stopwords
dropped. The stopword lists carry function words, very common verbs and adverbs
(Italian and English), so "sta", "fuori" or "going" never become chips.

The client shows the chips after All, before the groups. A chip applies topic
mode. It also adds the search API's video results for the topic as `trending`
candidates (cached 30 minutes); the engine only sees them as candidates, so the
Kotlin port may source them any way it likes.

Vectors added: `topic-chips` (kind `chips`: `{chips, labels}`) and
`topic-chip-filter` (a feed vector with `ctx.topic`). The vector runner gained the
`chips` kind. No existing vector changed.

Eligibility vectors: `chips-one-long-title`, `chips-recurring-topic`,
`chips-two-topics`, `chips-legacy-profile`, `chips-merged-devices` (a merge vector
carrying support). Every vector whose profile has topics changed shape (the entries
gained `videos` and hashes); `topic-chips` and `topic-chip-filter` also gained
watches on a second channel.

## Changes of 2026-12-22

Home showed videos the viewer had no interest in. Measured on a real account: a third of For you came from old uploads
of channels watched long ago and never followed, and unknown neighbours of the last five watched videos; the feed page
spanned 1.6 days; ages of related and channel lists were unknown. New vectors: `outside-needs-a-reason`,
`outside-bar-lowered`, `outside-bar-gone`, `seen-cards-sink`, `home-ages-in-words`. The strangers of the `quality-*`
vectors gained `seedCount: 2`, so the floor is still what drops them.

- `relatedSeeds(history, profile, now, count, skip)`: videos over 60 seconds watched to half or more, by
  `round6(completion * 0.5 ^ (ageDays / 7) * (0.3 + 0.7 * affinityNorm(channel)))`, one per channel, then the second of
  each, and so on. 15 items per seed, 3 uploads per Takeout channel.
- `interleaveRelated` counts in how many lists an item is (`seedCount`, present when over 1).
- `age.ts`: `publishedText` ("2 days ago", "3 giorni fa") gives the age when `published` is missing.
- Clients join pages 2 and 3 of the subscription feed (100 each) to the first, and ask neither trending nor popular.
- Clients keep on the device, not synced, how often each card was shown (`seen.ts`: 600 videos, 14 days) and pass it as
  `HomeInput.seen`. On the TV a card counts when it held focus for 1.5 seconds.
- Digest shelves are for followed channels only.

## Home assembly (`home.ts`)

Everything between the lists a Home fetches and the page it draws lives in `home.ts`, so the TV, the web's
new UI and the native app cannot drift. Each platform fetches the lists its own way (YouTube.js on the
web and the TV, InnerTube in Kotlin on the phone) and hands them over as `HomeItem`s. The golden vectors
`home-*.json` hold the Kotlin port to the same answer.

- `relatedSeeds(history, profile, now)`: the watched videos asked for related lists, the most telling first (order
  under "Changes of 2026-12-22"; `RELATED_SEEDS` = 5 a round, `RELATED_PER_SEED` = 15 from each list).
- `interleaveRelated(lists)`: one item from each seed in turn, repeats dropped; source `relatedRecent`,
  seeded by the video the list belongs to.
- `pickTakeoutChannels(profile, subscribed, now)`: up to `TAKEOUT_CHANNELS` = 6 Takeout channels not
  subscribed to, best affinity first (ties by id); `withTakeoutChannels(related, lists, trending)` appends
  the first `TAKEOUT_PER_CHANNEL` = 3 uploads of each (source `takeoutChannel`) and then the trending list.
- `toCandidate(item, source, seed)`: a list item as a candidate. Feed sources (`subscription`,
  `takeoutChannel`) read the platform's Short rule from `item.short`; any other source takes a video of
  1 to 60 seconds, or type `shortVideo`, for a Short. No id or no channel: no candidate.
- `assembleHome(input)`: subscription feed, recommendations (and `extra`, which a topic chip adds) as
  candidates in that order, the history as `progress`, `partial` (Continue) and `recentWatches` (Because you
  watched), then `buildFeed`. Returns the sections and the titles of the history.
- `layoutHome(sections, {head = 8, shortsAfter = 24, shorts})`: the vertical page: Continue shelf, the first
  `head` items of For you, the Because / digest / Explore shelves, the next items up to `shortsAfter`, the
  Shorts shelf, the rest. Without `shorts` there is no shelf and the rest follows the head.
- `tvRows(sections, {shorts})`: the horizontal page: For you, Shorts, Continue, the shelves in the engine's
  order; a topic chip is Continue then one row. Empty rows are left out. `TV_ROW_LIMIT` = 40 cards a row.
- `interleaveShorts(lists, 15)`: the Shorts shelf, one clip from each of the first `SHORTS_CHANNELS` = 5
  subscribed channels' Shorts tabs in turn, repeats dropped.

Vector kinds `home` (sections, titles, blocks, rows) and `homeSources` (seeds, interleaved related lists,
Takeout picks, merged recommendations, Shorts).
