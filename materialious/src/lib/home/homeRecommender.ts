// Recommendations for Home: the related videos of the last few videos watched, fetched side by side and kept in
// memory for 30 minutes so a tab switch or a refresh does not ask the server again. With no history (or none of
// its videos answering) the instance's popular list stands in, and trending after it. Every source may fail; a
// failure is an empty list, never an error, because Home does not wait for it.
// Pure: the network sits behind the functions it is given. Same rules as the native app's HomeRecommender.

import type { RankCandidate } from './homeRanker.js';

export interface HistoryLine {
	videoId: string;
	/** Epoch ms of the last watch; the newest seed first. */
	watched: number;
	lengthSeconds: number;
	progress: number;
}

export interface RecommendedVideo {
	videoId: string;
	authorId: string;
	/** Epoch seconds, 0 or absent when unknown. */
	published?: number;
	lengthSeconds?: number;
	isShort?: boolean;
	isLive?: boolean;
}

export interface HomeSignalsResult {
	recommendations: RankCandidate[];
	/** Watched to 90% or more. */
	watched: Set<string>;
	/** Anywhere in the history. */
	seen: Set<string>;
}

export interface RecommenderSources {
	history: () => Promise<HistoryLine[]>;
	related: (videoId: string) => Promise<RecommendedVideo[]>;
	popular: () => Promise<RecommendedVideo[]>;
	trending: () => Promise<RecommendedVideo[]>;
	clock?: () => number;
	ttlMillis?: number;
	seeds?: number;
	perSeed?: number;
}

export const SEEDS = 5;
export const PER_SEED = 10;
const WATCHED = 0.9;
const TTL = 30 * 60 * 1000;

/** A related item does not say it is a Short; a video of a minute or less is taken for one. */
export function toCandidate(video: RecommendedVideo): RankCandidate {
	const length = video.lengthSeconds ?? 0;
	return {
		videoId: video.videoId,
		channelId: video.authorId,
		publishedSeconds: video.published ?? 0,
		isShort: video.isShort === true || (length >= 1 && length <= 60),
		isLive: video.isLive === true,
		recommended: true
	};
}

/** One from each list in turn, so no single seed owns the front; repeats dropped. */
export function interleave<T extends { videoId: string }>(lists: T[][]): T[] {
	const out: T[] = [];
	const seen = new Set<string>();
	const longest = Math.max(0, ...lists.map((list) => list.length));
	for (let i = 0; i < longest; i++) {
		for (const list of lists) {
			const item = list[i];
			if (item && !seen.has(item.videoId)) {
				seen.add(item.videoId);
				out.push(item);
			}
		}
	}
	return out;
}

export function createHomeRecommender(sources: RecommenderSources) {
	const clock = sources.clock ?? Date.now;
	const ttl = sources.ttlMillis ?? TTL;
	const seeds = sources.seeds ?? SEEDS;
	const perSeed = sources.perSeed ?? PER_SEED;
	const cache = new Map<string, { at: number; items: RecommendedVideo[] }>();
	let signalsAt = 0;
	let signals: HomeSignalsResult | undefined;
	let inFlight: Promise<HomeSignalsResult> | undefined;

	async function guarded<T>(block: () => Promise<T[]>): Promise<T[]> {
		try {
			return (await block()) ?? [];
		} catch {
			return [];
		}
	}

	async function fromCache(key: string, fetch: () => Promise<RecommendedVideo[]>) {
		const hit = cache.get(key);
		if (hit && clock() - hit.at < ttl) return hit.items;
		const items = await guarded(fetch);
		// A failed or empty answer is not kept: the next load tries again.
		if (items.length > 0) cache.set(key, { at: clock(), items });
		return items;
	}

	async function compute(): Promise<HomeSignalsResult> {
		const entries = (await guarded(sources.history)).sort((a, b) => b.watched - a.watched);
		const watched = new Set(
			entries
				.filter((e) => e.lengthSeconds > 0 && e.progress >= e.lengthSeconds * WATCHED)
				.map((e) => e.videoId)
		);
		const seen = new Set(entries.map((e) => e.videoId));
		const seedIds = [...new Set(entries.map((e) => e.videoId))].slice(0, seeds);
		const lists = await Promise.all(
			seedIds.map((id) => fromCache(`seed:${id}`, () => sources.related(id)))
		);
		let recommendations = interleave(lists.map((list) => list.slice(0, perSeed)));
		if (recommendations.length === 0) recommendations = await fromCache('popular', sources.popular);
		if (recommendations.length === 0)
			recommendations = await fromCache('trending', sources.trending);
		return { recommendations: recommendations.map(toCandidate), watched, seen };
	}

	return {
		/** The cached answer while it is fresh; `force` (a refresh) asks again. */
		async load(force = false): Promise<HomeSignalsResult> {
			if (!force && signals && clock() - signalsAt < ttl) return signals;
			if (force) cache.clear();
			if (inFlight && !force) return inFlight;
			const run = compute().then((result) => {
				signals = result;
				signalsAt = clock();
				return result;
			});
			inFlight = run;
			try {
				return await run;
			} finally {
				if (inFlight === run) inFlight = undefined;
			}
		}
	};
}
