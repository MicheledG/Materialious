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
	DISCOVERY_FRESH_MIN_VIEWS,
	DISCOVERY_FRESH_MS,
	DISCOVERY_MIN_VIEWS,
	DISCOVERY_PERMILLE_PER_POINT,
	FOLLOW_TOPIC_FACTOR,
	FRESHNESS_FLOOR,
	FRESHNESS_HALF_LIFE_DAYS,
	FRESHNESS_UNKNOWN,
	MAX_LIVE,
	MMR_LAMBDA_MAX,
	MMR_LAMBDA_PER_POINT,
	PRIORITY_FACTOR,
	SOURCE_BOOST,
	SPAM_HASHTAG_SHARE,
	SPAM_HASHTAGS_MIN,
	SUBS_UNSEEN_BOOST,
	TAKEOUT_DEVICE,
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
import { containsPhrase, fold, idfTable, jaccard, tokenize, words } from './topics';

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
	tokens: string[];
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
function freshness(c: Candidate, now: number): number {
	return freshnessOf(c.publishedMs, now);
}
/** Click-through factor of a channel against the profile mean, clamped. */
function ctrFactorOf(view: ChannelView, mean: number): number {
	const ctr = (view.clk + CTR_PRIOR_CLICKS) / (view.imp + CTR_PRIOR_IMPRESSIONS);
	return Math.min(CTR_FACTOR_MAX, Math.max(CTR_FACTOR_MIN, ctr / mean));
}

/** Relevance of every candidate that survived the filters. */
export function scoreCandidates(candidates: Candidate[], profile: Profile, now: number): Scored[] {
	const bigrams = knownBigrams(profile);
	const weights = topicWeights(profile, now);
	let wmax = 0;
	for (const w of weights.values()) wmax = Math.max(wmax, w);
	const follow = activePhrases(profile, 'follow');
	const mean = meanCtr(profile, now);
	const tokenLists = candidates.map((c) =>
		tokenize([c.title, ...(c.keywords ?? [])].join(' '), bigrams)
	);
	const idf = idfTable(tokenLists);

	return candidates.map((c, i) => {
		const tokens = tokenLists[i];
		const view = channelView(profile, c.channelId, now);
		const affinity = AFFINITY_BASE[c.source] + AFFINITY_SCALE * affinityNorm(view);
		const ctrFactor = ctrFactorOf(view, mean);

		let s = 0;
		let topToken = '';
		let topVal = 0;
		if (wmax > 0) {
			for (const t of [...tokens].sort(cmpStr)) {
				const w = weights.get(t);
				if (!w) continue;
				const v = (w / wmax) * idf(t);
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
		const rel = round6(
			affinity *
				ctrFactor *
				topicBoost *
				freshness(c, now) *
				PRIORITY_FACTOR[priorityOf(profile, c.channelId) as 'more' | 'normal' | 'less'] *
				(followed ? FOLLOW_TOPIC_FACTOR : 1) *
				SOURCE_BOOST[c.source]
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
			tokens,
			reason,
			pool: isDiscoverSource(c.source) ? 'explore' : 'main'
		};
	});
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

	const all = scoreCandidates(filterCandidates(candidates, profile, opts), profile, now)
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
			let maxSim = 0;
			for (const t of selected) {
				const sim = t.c.channelId === s.c.channelId ? 1 : jaccard(s.tokens, t.tokens);
				if (sim > maxSim) maxSim = sim;
			}
			const val = round6(lambda * s.relN - (1 - lambda) * maxSim);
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
