// The order of Home: subscriptions and recommendations in one diversified list.
// Pure and dependency-free, so it runs under `node --test` and in the Tizen build.
// Same rules as the native Android app's HomeFeedRanker.

/** One video Home may show, from the subscription feed or from a recommendation. */
export interface RankCandidate {
	videoId: string;
	channelId: string;
	/** Epoch seconds; 0 when the source does not say (every recommendation). */
	publishedSeconds: number;
	isShort: boolean;
	/** Live now or upcoming. */
	isLive: boolean;
	recommended: boolean;
}

/** What the viewer already did, and chose to hide; all of it is device-local. */
export interface RankSignals {
	/** Watched to at least 90%: dropped wherever they come from. */
	watched: ReadonlySet<string>;
	/** Anywhere in the history: dropped from the recommendations only. */
	seen: ReadonlySet<string>;
	hiddenVideos: ReadonlySet<string>;
	hiddenChannels: ReadonlySet<string>;
}

export interface RankOptions {
	halfLifeSeconds: number;
	/** The freshness given to a video whose age is unknown. */
	unknownFreshness: number;
	/** Each further video of a channel already placed multiplies the score by this. */
	repetitionPenalty: number;
	channelCap: number;
	capSlots: number;
	/** Every nth slot is a recommendation while any remain. */
	recommendEvery: number;
	/** Live and upcoming videos kept in the whole list. */
	maxLive: number;
	allowShorts: boolean;
}

export const defaultRankOptions: RankOptions = {
	halfLifeSeconds: 3 * 24 * 3600,
	unknownFreshness: 0.35,
	repetitionPenalty: 0.5,
	channelCap: 2,
	capSlots: 20,
	recommendEvery: 3,
	maxLive: 1,
	allowShorts: false
};

export function candidate(
	videoId: string,
	channelId: string,
	extra: Partial<Omit<RankCandidate, 'videoId' | 'channelId'>> = {}
): RankCandidate {
	return {
		videoId,
		channelId,
		publishedSeconds: 0,
		isShort: false,
		isLive: false,
		recommended: false,
		...extra
	};
}

export function noSignals(): RankSignals {
	return {
		watched: new Set(),
		seen: new Set(),
		hiddenVideos: new Set(),
		hiddenChannels: new Set()
	};
}

interface Scored {
	candidate: RankCandidate;
	score: number;
	/** Place in the input of its own pool: the tie-break. */
	order: number;
}

export function freshness(c: RankCandidate, nowSeconds: number, o: RankOptions): number {
	if (c.publishedSeconds <= 0) return o.unknownFreshness;
	const age = Math.max(0, nowSeconds - c.publishedSeconds);
	return Math.pow(0.5, age / o.halfLifeSeconds);
}

/**
 * Drops duplicates (the subscription copy wins), Shorts, hidden videos and channels, what was watched, and
 * live videos past `maxLive`. The rest are placed one slot at a time: the best score of the pool the slot
 * belongs to, where a score is freshness times `repetitionPenalty` for every video of the same channel already
 * placed. At most `channelCap` videos of a channel fill the first `capSlots` slots and two in a row never come
 * from one channel; both rules give way, in that order, only when nothing else is left to place. Ties go to
 * the candidate that came first in the input.
 */
export function rankHome(
	subscriptions: readonly RankCandidate[],
	recommendations: readonly RankCandidate[],
	nowSeconds: number,
	signals: RankSignals = noSignals(),
	options: Partial<RankOptions> = {}
): RankCandidate[] {
	const o: RankOptions = { ...defaultRankOptions, ...options };
	const taken = new Set<string>();
	let live = 0;

	function admit(c: RankCandidate, recommended: boolean): boolean {
		if (
			signals.hiddenVideos.has(c.videoId) ||
			signals.hiddenChannels.has(c.channelId) ||
			signals.watched.has(c.videoId)
		)
			return false;
		if (c.isShort && !o.allowShorts) return false;
		if (recommended && signals.seen.has(c.videoId)) return false;
		if (c.isLive && live >= o.maxLive) return false;
		if (taken.has(c.videoId)) return false;
		taken.add(c.videoId);
		if (c.isLive) live++;
		return true;
	}

	const subs: Scored[] = subscriptions
		.filter((c) => admit(c, false))
		.map((c, order) => ({ candidate: c, score: freshness(c, nowSeconds, o), order }));
	const recs: Scored[] = recommendations
		.filter((c) => admit(c, true))
		.map((c, order) => ({
			candidate: { ...c, recommended: true },
			score: freshness(c, nowSeconds, o),
			order
		}));

	const placed: RankCandidate[] = [];
	const perChannel = new Map<string, number>();
	const count = (channel: string) => perChannel.get(channel) ?? 0;
	// Strict first; then the no-repeat rule gives way, then the cap, then both.
	const relaxations: [boolean, boolean][] = [
		[true, true],
		[false, true],
		[true, false],
		[false, false]
	];

	while (subs.length > 0 || recs.length > 0) {
		const slot = placed.length;
		const wantsRecommendation =
			o.recommendEvery > 0 && slot % o.recommendEvery === o.recommendEvery - 1;
		const pools = wantsRecommendation ? [recs, subs] : [subs, recs];
		const last = placed.length ? placed[placed.length - 1].channelId : undefined;
		let pickedPool: Scored[] | undefined;
		let picked: Scored | undefined;

		search: for (const [noRepeat, capped] of relaxations) {
			for (const pool of pools) {
				let best: Scored | undefined;
				let bestScore = -1;
				for (const s of pool) {
					const channel = s.candidate.channelId;
					if (noRepeat && channel === last) continue;
					if (capped && slot < o.capSlots && count(channel) >= o.channelCap) continue;
					const score = s.score * Math.pow(o.repetitionPenalty, count(channel));
					if (!best || score > bestScore || (score === bestScore && s.order < best.order)) {
						best = s;
						bestScore = score;
					}
				}
				if (best) {
					pickedPool = pool;
					picked = best;
					break search;
				}
			}
		}
		if (!pickedPool || !picked) break;
		pickedPool.splice(pickedPool.indexOf(picked), 1);
		placed.push(picked.candidate);
		perChannel.set(picked.candidate.channelId, count(picked.candidate.channelId) + 1);
	}
	return placed;
}

/**
 * Keeps the first `keep` entries of `previous` where they are and lays the rest of `ranked` after them, so a
 * list that changes under the viewer's finger changes only below what is on screen.
 */
export function keepingPrefix(
	previous: readonly string[],
	keep: number,
	ranked: readonly string[]
): string[] {
	const still = new Set(ranked);
	const head = previous.slice(0, Math.max(0, keep)).filter((id) => still.has(id));
	const headSet = new Set(head);
	return [...head, ...ranked.filter((id) => !headSet.has(id))];
}
