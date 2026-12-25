import {
	AFFINITY_BASE,
	AFFINITY_SCALE,
	CANDIDATE_CAP,
	CHANNEL_CAP,
	CHANNEL_CAP_WINDOW,
	CTR_FACTOR_MAX,
	CTR_FACTOR_MIN,
	CTR_PRIOR_CLICKS,
	CTR_PRIOR_IMPRESSIONS,
	DAY_MS,
	DEFAULT_LIMIT,
	DISCOVERY_DEFAULT,
	DISCOVERY_FRESH_MIN_VIEWS,
	DISCOVERY_FRESH_MS,
	DISCOVERY_MIN_VIEWS,
	DISCOVERY_PERMILLE_PER_POINT,
	DISCOVER_FRESHNESS_FLOOR,
	DISCOVER_HALF_LIFE_DAYS,
	EVIDENCE_MIN,
	EVIDENCE_SEED_ONE,
	EVIDENCE_SEED_TWO,
	EVIDENCE_SEEDS,
	EVIDENCE_TOPIC,
	FOLLOW_TOPIC_FACTOR,
	FRESHNESS_FLOOR,
	FRESHNESS_HALF_LIFE_DAYS,
	FRESHNESS_UNKNOWN,
	MAX_LIVE,
	MMR_LAMBDA_MAX,
	MMR_LAMBDA_PER_POINT,
	OUTSIDE_CHANNEL_MAX,
	PRIORITY_FACTOR,
	SEEN_FACTOR,
	SEEN_FREE,
	SOURCE_BOOST,
	SPAM_HASHTAG_SHARE,
	SPAM_HASHTAGS_MIN,
	SUBS_UNSEEN_BOOST,
	TAKEOUT_DEVICE,
	TAKEOUT_MAX_AGE_DAYS,
	TOPIC_BOOST_MAX,
	TOPIC_REASON_MIN_SIM,
	TOPIC_SIM_SATURATION,
	WATCHED_DROP
} from './constants';
import {
	activeGroups,
	activePhrases,
	affinityNorm,
	channelView,
	type ChannelView,
	discoveryOf,
	isHidden,
	meanCtr,
	priorityOf,
	round6,
	topicWeights,
	type Profile
} from './profile';
import { knownBigrams } from './signals';
import { containsPhrase, fold, idfTable, isWeakTopic, jaccard, tokenize, words } from './topics';

export type Source =
	'subscription' | 'takeoutChannel' | 'relatedRecent' | 'relatedLiked' | 'trending' | 'popular';

/** Dedupe precedence: the first source in this list wins a duplicate. */
export const SOURCE_ORDER: readonly Source[] = [
	'subscription',
	'takeoutChannel',
	'relatedRecent',
	'relatedLiked',
	'trending',
	'popular'
];

export interface Candidate {
	videoId: string;
	title: string;
	channelId: string;
	/** ms since epoch, null when unknown */
	publishedMs: number | null;
	lengthSeconds: number;
	isLive: boolean;
	isShort: boolean;
	source: Source;
	/** The watched or liked video a related candidate came from. */
	seedVideoId?: string;
	/** How many watched videos lead to it; absent means one. */
	seedCount?: number;
	keywords?: string[];
	/** Views (viewers, for a live); absent or null when the list does not say. */
	viewCount?: number | null;
}

export interface RankOptions {
	now: number;
	/** Ids of the channels the viewer is subscribed to: their videos are never held to the discovery floor. */
	subscribed?: readonly string[];
	limit?: number;
	/** Show only this group's channels. */
	groupId?: string;
	/** videoId -> fraction watched in [0, 1]. */
	progress?: Record<string, number>;
	/** videoId -> times its card was shown without being opened. */
	seen?: Record<string, number>;
	/** videoId -> title of the watched videos, to compare a related video with the one it came from. */
	titles?: Record<string, string>;
	/** The viewer picked this list (a topic, a group): its videos need no further reason to be in it. */
	asked?: boolean;
	/** Overrides the profile's discovery value. */
	discovery?: number;
}

export type Pool = 'main' | 'explore';
export interface RankedItem {
	videoId: string;
	channelId: string;
	score: number;
	reason: string;
	pool: Pool;
}

export interface Scored {
	c: Candidate;
	rel: number;
	relN: number;
	tokenSet: ReadonlySet<string>;
	/** The likeness to the closest video already placed. */
	maxSim: number;
	reason: string;
	pool: Pool;
}

const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function isDiscoverSource(s: Source) {
	return s !== 'subscription' && s !== 'takeoutChannel';
}

const TITLE_SPACE = /[ \t\n\r\u00A0]+/;
const HASHTAG = /^#[\p{L}\p{N}]/u;

/** A title that is mostly hashtags: at least SPAM_HASHTAGS_MIN of them, or more than SPAM_HASHTAG_SHARE of its words. */
export function isHashtagSpam(title: string): boolean {
	const parts = title.split(TITLE_SPACE).filter((w) => w !== '');
	const tags = parts.filter((w) => HASHTAG.test(w)).length;
	return (
		tags >= SPAM_HASHTAGS_MIN || (parts.length > 0 && tags / parts.length > SPAM_HASHTAG_SHARE)
	);
}

/** A channel the viewer knows: in the Takeout, or set to More often. Subscriptions come from the options. */
export function isKnownChannel(profile: Profile, channelId: string): boolean {
	return (
		TAKEOUT_DEVICE in (profile.channels[channelId] ?? {}) ||
		priorityOf(profile, channelId) === 'more'
	);
}

/**
 * What a video of a channel the viewer neither follows nor knows must clear to reach Home: no live or
 * premiere, at least DISCOVERY_MIN_VIEWS views, DISCOVERY_FRESH_MIN_VIEWS in its first day, no hashtag spam.
 */
export function failsDiscoveryFloor(c: Candidate, now: number): boolean {
	if (c.isLive) return true;
	const views = c.viewCount ?? null;
	if (views === null || views < DISCOVERY_MIN_VIEWS) return true;
	if (
		c.publishedMs !== null &&
		now - c.publishedMs < DISCOVERY_FRESH_MS &&
		views < DISCOVERY_FRESH_MIN_VIEWS
	)
		return true;
	return isHashtagSpam(c.title);
}

/** Hard filters and duplicate collapse. Output order = input order. */
export function filterCandidates(
	candidates: readonly Candidate[],
	profile: Profile,
	opts: Pick<RankOptions, 'progress' | 'groupId' | 'now' | 'subscribed'>
): Candidate[] {
	const followed = new Set(opts.subscribed ?? []);
	const block = activePhrases(profile, 'block');
	const group = opts.groupId ? activeGroups(profile).find((g) => g.id === opts.groupId) : undefined;
	const groupSet = group ? new Set(group.channelIds) : null;

	const best = new Map<string, Candidate>();
	for (const c of candidates) {
		const cur = best.get(c.videoId);
		if (!cur || SOURCE_ORDER.indexOf(c.source) < SOURCE_ORDER.indexOf(cur.source)) {
			best.set(c.videoId, c);
		}
	}
	const out: Candidate[] = [];
	const seen = new Set<string>();
	for (const c of candidates) {
		if (best.get(c.videoId) !== c || seen.has(c.videoId)) continue;
		seen.add(c.videoId);
		if (c.isShort) continue;
		if (isHidden(profile, 'hiddenVideos', c.videoId)) continue;
		if (isHidden(profile, 'hiddenChannels', c.channelId)) continue;
		if (priorityOf(profile, c.channelId) === 'never') continue;
		if ((opts.progress?.[c.videoId] ?? 0) >= WATCHED_DROP) continue;
		if (groupSet && !groupSet.has(c.channelId)) continue;
		if (
			isDiscoverSource(c.source) &&
			!followed.has(c.channelId) &&
			!isKnownChannel(profile, c.channelId) &&
			failsDiscoveryFloor(c, opts.now)
		)
			continue;
		if (block.length > 0) {
			const text = words([c.title, ...(c.keywords ?? [])].join(' ')).join(' ');
			if (block.some((b) => containsPhrase(text, b))) continue;
		}
		out.push(c);
	}
	return out;
}

function freshnessOf(publishedMs: number | null, now: number): number {
	if (publishedMs === null) return FRESHNESS_UNKNOWN;
	const ageDays = Math.max(0, now - publishedMs) / DAY_MS;
	return Math.max(FRESHNESS_FLOOR, Math.pow(0.5, ageDays / FRESHNESS_HALF_LIFE_DAYS));
}
/** A followed channel's upload is news and fades in days; a suggestion fades in months. */
function freshness(c: Candidate, now: number, outside: boolean): number {
	if (!outside || c.publishedMs === null) return freshnessOf(c.publishedMs, now);
	const ageDays = Math.max(0, now - c.publishedMs) / DAY_MS;
	return Math.max(DISCOVER_FRESHNESS_FLOOR, Math.pow(0.5, ageDays / DISCOVER_HALF_LIFE_DAYS));
}
/** Click-through factor of a channel against the profile mean, clamped. */
function ctrFactorOf(view: ChannelView, mean: number): number {
	const ctr = (view.clk + CTR_PRIOR_CLICKS) / (view.imp + CTR_PRIOR_IMPRESSIONS);
	return Math.min(CTR_FACTOR_MAX, Math.max(CTR_FACTOR_MIN, ctr / mean));
}

export type ScoreContext = Pick<
	RankOptions,
	'subscribed' | 'seen' | 'titles' | 'asked' | 'discovery'
>;

/** The evidence a video from outside the subscriptions needs at a discovery setting. */
export function evidenceBar(discovery: number): number {
	return round6(EVIDENCE_MIN * Math.min(1, (100 - discovery) / (100 - DISCOVERY_DEFAULT)));
}

/** How much a related video's title has to do with the watched one's: telling words in common. */
function seedEvidence(tokens: readonly string[], seedTokens: ReadonlySet<string>): number {
	let shared = 0;
	for (const t of tokens) if (!t.includes(' ') && seedTokens.has(t) && !isWeakTopic(t)) shared++;
	return shared === 0 ? 0 : shared === 1 ? EVIDENCE_SEED_ONE : EVIDENCE_SEED_TWO;
}

/**
 * Relevance of every candidate that survived the filters. A video from outside the subscriptions needs a reason of
 * its own (a channel the viewer watches, their topics, the watched video it is related to); without one it is left out.
 */
export function scoreCandidates(
	candidates: Candidate[],
	profile: Profile,
	now: number,
	ctx: ScoreContext = {}
): Scored[] {
	const followedIds = new Set(ctx.subscribed ?? []);
	const bar = evidenceBar(ctx.discovery ?? discoveryOf(profile));
	const bigrams = knownBigrams(profile);
	const weights = topicWeights(profile, now);
	let wmax = 0;
	for (const [t, w] of weights) if (!isWeakTopic(t)) wmax = Math.max(wmax, w);
	const follow = activePhrases(profile, 'follow');
	const mean = meanCtr(profile, now);
	const tokenLists = candidates.map((c) =>
		tokenize([c.title, ...(c.keywords ?? [])].join(' '), bigrams)
	);
	const idf = idfTable(tokenLists);
	const seedTokens = new Map<string, Set<string>>();
	const seedTokensOf = (id: string) => {
		let set = seedTokens.get(id);
		if (!set) seedTokens.set(id, (set = new Set(tokenize(ctx.titles?.[id] ?? ''))));
		return set;
	};

	const scored = candidates.map((c, i): Scored | null => {
		const tokens = tokenLists[i];
		const view = channelView(profile, c.channelId, now);
		const outside = c.source !== 'subscription' && !followedIds.has(c.channelId);
		const ctrFactor = ctrFactorOf(view, mean);

		let s = 0;
		let topToken = '';
		let topVal = 0;
		if (wmax > 0) {
			for (const t of [...tokens].sort(cmpStr)) {
				const w = weights.get(t);
				if (!w || isWeakTopic(t)) continue;
				const v = Math.sqrt(w / wmax) * idf(t);
				s += v;
				if (v > topVal) {
					topVal = v;
					topToken = t;
				}
			}
		}
		const topicSim = s / (s + TOPIC_SIM_SATURATION);
		const topicBoost = 1 + TOPIC_BOOST_MAX * topicSim;

		const text = words([c.title, ...(c.keywords ?? [])].join(' ')).join(' ');
		const followed = follow.find((f) => containsPhrase(text, f));
		let interest = affinityNorm(view);
		if (outside) {
			if (
				c.source === 'takeoutChannel' &&
				c.publishedMs !== null &&
				now - c.publishedMs > TAKEOUT_MAX_AGE_DAYS * DAY_MS
			)
				return null;
			interest = Math.max(
				interest,
				EVIDENCE_TOPIC * topicSim,
				c.seedVideoId ? seedEvidence(tokens, seedTokensOf(c.seedVideoId)) : 0,
				(c.seedCount ?? 1) > 1 ? EVIDENCE_SEEDS : 0
			);
			const asked =
				ctx.asked || followed !== undefined || priorityOf(profile, c.channelId) === 'more';
			if (interest < bar && !asked) return null;
		}
		const affinity = AFFINITY_BASE[outside ? c.source : 'subscription'] + AFFINITY_SCALE * interest;
		const shownTimes = Math.max(0, (ctx.seen?.[c.videoId] ?? 0) - SEEN_FREE);
		const rel = round6(
			affinity *
				ctrFactor *
				topicBoost *
				freshness(c, now, outside) *
				Math.pow(SEEN_FACTOR, shownTimes) *
				PRIORITY_FACTOR[priorityOf(profile, c.channelId) as 'more' | 'normal' | 'less'] *
				(followed ? FOLLOW_TOPIC_FACTOR : 1) *
				SOURCE_BOOST[outside ? c.source : 'subscription']
		);

		let reason: string;
		if (followed) reason = `followTopic:${followed}`;
		else if (
			isDiscoverSource(c.source) &&
			!c.seedVideoId &&
			topicSim >= TOPIC_REASON_MIN_SIM &&
			topToken !== ''
		) {
			reason = `topic:${topToken}`;
		} else if (c.source === 'subscription') reason = 'subscribed';
		else if (c.source === 'takeoutChannel') reason = 'takeoutChannel';
		else if (c.source === 'trending') reason = 'trending';
		else if (c.source === 'popular') reason = 'explore';
		else reason = c.seedVideoId ? `because:${c.seedVideoId}` : 'explore';

		return {
			c,
			rel,
			relN: 0,
			tokenSet: new Set(tokens),
			maxSim: 0,
			reason,
			pool: outside ? 'explore' : 'main'
		};
	});
	return scored.filter((s): s is Scored => s !== null);
}

function byRel(a: Scored, b: Scored) {
	return b.rel - a.rel || cmpStr(a.c.videoId, b.c.videoId);
}

function normalize(pool: Scored[]) {
	const max = pool.length > 0 ? pool[0].rel : 0;
	for (const s of pool) s.relN = max > 0 ? s.rel / max : 0;
}

export function mmrLambda(discovery: number): number {
	return round6(MMR_LAMBDA_MAX - MMR_LAMBDA_PER_POINT * discovery);
}

/** Integer Bresenham: does slot `i` (0-based) go to the explore pool? */
export function exploreSlot(i: number, discovery: number): boolean {
	const p = discovery * DISCOVERY_PERMILLE_PER_POINT;
	return Math.floor(((i + 1) * p) / 1000) > Math.floor((i * p) / 1000);
}

export function rank(
	candidates: readonly Candidate[],
	profile: Profile,
	opts: RankOptions
): RankedItem[] {
	const now = opts.now;
	const discovery = Math.max(0, Math.min(100, Math.round(opts.discovery ?? discoveryOf(profile))));
	const limit = opts.limit ?? DEFAULT_LIMIT;
	const lambda = mmrLambda(discovery);

	const all = scoreCandidates(filterCandidates(candidates, profile, opts), profile, now, {
		...opts,
		discovery
	})
		.sort(byRel)
		.slice(0, CANDIDATE_CAP);
	let main = all.filter((s) => s.pool === 'main');
	const explore = discovery === 0 ? [] : all.filter((s) => s.pool === 'explore');
	if (discovery === 0 && main.length === 0) main = all;
	normalize(main);
	normalize(explore);

	const selected: Scored[] = [];
	const perChannel = new Map<string, number>();
	let live = 0;

	const eligible = (s: Scored, relax: number, i: number) => {
		if (s.c.isLive && live >= MAX_LIVE) return false;
		if (s.pool === 'explore' && (perChannel.get(s.c.channelId) ?? 0) >= OUTSIDE_CHANNEL_MAX)
			return false;
		if (
			relax < 1 &&
			selected.length > 0 &&
			selected[selected.length - 1].c.channelId === s.c.channelId
		) {
			return false;
		}
		if (
			relax < 2 &&
			i < CHANNEL_CAP_WINDOW &&
			(perChannel.get(s.c.channelId) ?? 0) >= CHANNEL_CAP
		) {
			return false;
		}
		return true;
	};
	const pick = (pool: Scored[], relax: number, i: number): Scored | null => {
		let best: Scored | null = null;
		let bestVal = 0;
		for (const s of pool) {
			if (!eligible(s, relax, i)) continue;
			const val = round6(lambda * s.relN - (1 - lambda) * s.maxSim);
			if (best === null || val > bestVal || (val === bestVal && byRel(s, best) < 0)) {
				best = s;
				bestVal = val;
			}
		}
		return best;
	};

	for (let i = 0; i < limit; i++) {
		const order = exploreSlot(i, discovery) ? [explore, main] : [main, explore];
		let chosen: Scored | null = null;
		let from: Scored[] | null = null;
		// Inside the cap window the per-channel cap is never relaxed: a shorter list beats breaking it.
		const passes = i < CHANNEL_CAP_WINDOW ? 2 : 3;
		for (let relax = 0; relax < passes && !chosen; relax++) {
			for (const pool of order) {
				const s = pick(pool, relax, i);
				if (s) {
					chosen = s;
					from = pool;
					break;
				}
			}
		}
		if (!chosen || !from) break;
		from.splice(from.indexOf(chosen), 1);
		selected.push(chosen);
		// Each video is compared once with each placed one: doing it again for every slot took seconds on a TV.
		for (const pool of order) {
			for (const s of pool) {
				const sim = s.c.channelId === chosen.c.channelId ? 1 : jaccard(s.tokenSet, chosen.tokenSet);
				if (sim > s.maxSim) s.maxSim = sim;
			}
		}
		perChannel.set(chosen.c.channelId, (perChannel.get(chosen.c.channelId) ?? 0) + 1);
		if (chosen.c.isLive) live++;
	}

	return selected.map((s) => ({
		videoId: s.c.videoId,
		channelId: s.c.channelId,
		score: s.rel,
		reason: s.reason,
		pool: s.pool
	}));
}

/* ------------------------------------------------- subscribed channel order */

export type ChannelOrderMode = 'relevant' | 'new' | 'name';

export interface OrderChannel {
	id: string;
	name: string;
	/** Publication time of the channel's newest known upload, ms since epoch; null when unknown. */
	latestMs: number | null;
	/** The channel has an upload its owner has not looked at (the dot in the Subscriptions strip). */
	unseen: boolean;
}

const PRIORITY_TIER = { more: 0, normal: 1, less: 2, never: 3 } as const;

/**
 * The subscribed channels in display order (docs/subscriptions-order.md). Pure: `now` is an input,
 * the profile is read only through the same views the Home ranker uses.
 */
export function orderChannels(
	channels: readonly OrderChannel[],
	profile: Profile,
	now: number,
	mode: ChannelOrderMode
): string[] {
	const latest = (c: OrderChannel) => c.latestMs ?? -1;
	const byName = (a: OrderChannel, b: OrderChannel) =>
		cmpStr(fold(a.name), fold(b.name)) || cmpStr(a.name, b.name) || cmpStr(a.id, b.id);
	const byLatest = (a: OrderChannel, b: OrderChannel) => latest(b) - latest(a) || byName(a, b);

	if (mode === 'name') return [...channels].sort(byName).map((c) => c.id);
	if (mode === 'new') {
		return [...channels]
			.sort((a, b) => Number(b.unseen) - Number(a.unseen) || byLatest(a, b))
			.map((c) => c.id);
	}
	const mean = meanCtr(profile, now);
	const scored = channels.map((c) => {
		const view = channelView(profile, c.id, now);
		const boost = c.unseen ? SUBS_UNSEEN_BOOST * freshnessOf(c.latestMs, now) : 0;
		return {
			c,
			tier: PRIORITY_TIER[priorityOf(profile, c.id)],
			score: round6(affinityNorm(view) * ctrFactorOf(view, mean) + boost)
		};
	});
	return scored
		.sort((a, b) => a.tier - b.tier || b.score - a.score || byLatest(a.c, b.c))
		.map((s) => s.c.id);
}
