// Every tunable of the feed engine in one place. The values are part of the
// spec (docs/home-feed-engine.md); a port must use the same numbers.

export const DAY_MS = 86_400_000;
export const MINUTE_MS = 60_000;

/** Half-life of channel affinity and topic weights, in days. */
export const AFFINITY_HALF_LIFE_DAYS = 90;
/** Half-life of the freshness factor, in days. */
export const FRESHNESS_HALF_LIFE_DAYS = 3;
export const FRESHNESS_UNKNOWN = 0.35;
export const FRESHNESS_FLOOR = 0.05;
/** A suggestion ages slower than a followed channel's upload: a good explainer is still good next month. */
export const DISCOVER_HALF_LIFE_DAYS = 30;
export const DISCOVER_FRESHNESS_FLOOR = 0.2;

export const WATCH_MIN_SECONDS = 10;
/** Completion assumed for a Takeout history entry (Takeout has no progress). */
export const TAKEOUT_COMPLETION = 0.7;
/** Most recent entries of the app's own watch history used to seed a profile that has none. */
export const HISTORY_SEED_MAX = 200;

export const IMPRESSION_MIN_RATIO = 0.5;
export const IMPRESSION_MIN_MS = 1000;

/** affNorm = raw / (raw + AFFINITY_K). */
export const AFFINITY_K = 8;
export const LIKE_AFFINITY = 2;
export const LIKE_TOPIC_WEIGHT = 1;

export const CTR_PRIOR_CLICKS = 1;
export const CTR_PRIOR_IMPRESSIONS = 5;
export const CTR_FACTOR_MIN = 0.2;
export const CTR_FACTOR_MAX = 1.25;

export const AFFINITY_BASE = {
	subscription: 0.15,
	takeoutChannel: 0.05,
	relatedRecent: 0.05,
	relatedLiked: 0.05,
	trending: 0.05,
	popular: 0.05
} as const;
export const AFFINITY_SCALE = 0.85;

export const SOURCE_BOOST = {
	subscription: 1,
	takeoutChannel: 0.6,
	relatedRecent: 0.8,
	relatedLiked: 0.8,
	trending: 0.5,
	popular: 0.4
} as const;

export const PRIORITY_FACTOR = { more: 1.6, normal: 1, less: 0.4 } as const;
export const FOLLOW_TOPIC_FACTOR = 1.5;
/**
 * Evidence of interest in a video from outside the subscriptions, in [0, 1): the best of the channel's affinity
 * and of these weights. Below EVIDENCE_MIN the video is not shown at all: popularity is not a reason. A viewer who
 * raises the discovery setting above its default lowers the bar, down to none at 100.
 */
export const EVIDENCE_MIN = 0.3;
/** Times topicSim: one strong topic is not enough, two are. */
export const EVIDENCE_TOPIC = 0.6;
/** The title shares one, or two or more, telling words with the watched video it is related to. */
export const EVIDENCE_SEED_ONE = 0.35;
export const EVIDENCE_SEED_TWO = 0.55;
/** Two or more watched videos lead to it. */
export const EVIDENCE_SEEDS = 0.5;
/** A Takeout channel's upload older than this is not news from it. */
export const TAKEOUT_MAX_AGE_DAYS = 30;
/** Videos of one channel outside the subscriptions in the whole list. */
export const OUTSIDE_CHANNEL_MAX = 2;
/** A card shown this often without being opened starts to lose score, by SEEN_FACTOR for each time more. */
export const SEEN_FREE = 2;
export const SEEN_FACTOR = 0.6;
/** boost = 1 + TOPIC_BOOST_MAX * topicSim, topicSim in [0, 1). */
export const TOPIC_BOOST_MAX = 0.5;
export const TOPIC_SIM_SATURATION = 1;
/** A non-subscribed candidate with topicSim >= this is reasoned `topic:`. */
export const TOPIC_REASON_MIN_SIM = 0.5;

export const DISCOVERY_DEFAULT = 30;
/** Share of discover slots in permille per discovery point (100 -> 500). */
export const DISCOVERY_PERMILLE_PER_POINT = 5;
export const MMR_LAMBDA_MAX = 0.85;
export const MMR_LAMBDA_PER_POINT = 0.003;

/** Half-life of a watched video as a seed for related lists, in days. */
export const SEED_HALF_LIFE_DAYS = 7;

export const CANDIDATE_CAP = 600;
export const DEFAULT_LIMIT = 100;
/** Topic chips shown after All on Home. */
export const CHIP_MAX = 8;
/** A topic is offered as a chip only when it was seen in this many distinct watched videos... */
export const CHIP_MIN_VIDEOS = 3;
/** ...from this many distinct channels. */
export const CHIP_MIN_CHANNELS = 2;
/** Fewer eligible topics than this and Home shows no topic chips at all. */
export const CHIP_MIN_TOPICS = 2;
/** A word joins a topic's search when it is in this many watched titles with the topic, and in this share of them. */
export const TOPIC_COMPANION_MIN_TITLES = 3;
export const TOPIC_COMPANION_MIN_SHARE = 0.4;
/** Channel hashes kept per topic entry; only "at least CHIP_MIN_CHANNELS" is ever asked. */
export const TOPIC_CHANNEL_HASHES = 2;
export const CHANNEL_CAP_WINDOW = 20;
export const CHANNEL_CAP = 2;
export const MAX_LIVE = 1;
/** Discovery quality floor: a stranger's video needs at least this many views... */
export const DISCOVERY_MIN_VIEWS = 1000;
/** ...and, while it is younger than DISCOVERY_FRESH_MS, at least this many. */
export const DISCOVERY_FRESH_MS = DAY_MS;
export const DISCOVERY_FRESH_MIN_VIEWS = 300;
/** A title with this many hashtags, or a hashtag share of its words above SPAM_HASHTAG_SHARE, is spam. */
export const SPAM_HASHTAGS_MIN = 3;
export const SPAM_HASHTAG_SHARE = 0.4;
/** Weight taken from each known topic of a video the viewer is not interested in. */
export const NOT_INTERESTED_TOPIC_PENALTY = 0.5;
/** ...or this share of what the topic weighs, when that is more. */
export const NOT_INTERESTED_TOPIC_SHARE = 0.25;
export const WATCHED_DROP = 0.9;

export const CONTINUE_MIN = 0.05;
export const CONTINUE_MAX = 0.9;
/** A very long video stays on the shelf by time: this much watched is enough... */
export const CONTINUE_MIN_SECONDS = 600;
/** ...and past CONTINUE_MAX it is finished only with less than this left. */
export const CONTINUE_END_SECONDS = 600;
export const CONTINUE_LIMIT = 10;
export const BECAUSE_SHELVES = 2;
export const BECAUSE_MIN_ITEMS = 3;
export const BECAUSE_MAX_ITEMS = 8;
export const BECAUSE_SEED_MIN_COMPLETION = 0.5;
export const DIGEST_MIN_UPLOADS = 6;
export const DIGEST_WINDOW_DAYS = 7;
export const DIGEST_MAX_ITEMS = 12;
export const DIGEST_MAX_SHELVES = 2;
export const EXPLORE_MIN_DISCOVERY = 50;
export const EXPLORE_MIN_ITEMS = 4;
export const EXPLORE_MAX_ITEMS = 8;

export const MAX_CHANNELS = 500;
export const MAX_TOPICS = 300;
export const MAX_PROFILE_BYTES = 60_000;
export const KEYVALUE_CHUNK = 2000;
export const TOPICS_PER_TITLE = 12;
export const BIGRAM_MIN_COUNT = 3;
export const TAKEOUT_DEVICE = 'tk';

/** Subscribed channel order: score added for a channel with an unseen upload, times its freshness. */
export const SUBS_UNSEEN_BOOST = 0.2;
