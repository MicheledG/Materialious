// Home's inputs: the subscription feed, the lists the engine draws recommendations from, and the history.
import {
	getChannelContent,
	getSearch,
	getSubscriptions,
	getTrending,
	getVideoPage,
	getWatchHistory
} from '#lib/api/index';
import type { VideoWatchHistory } from '#lib/api/model';
import { channelView, affinityNorm, type Profile } from './engine/profile';
import type { Candidate } from './engine/rank';
import { buildFeed, type FeedContext, type Section } from './engine/shelves';
import { toCandidate } from './homeModel';
import { seedProfileFromHistory } from './historySeed';
import { feedProfileStore, syncProfile, updateProfile } from './profileStore';
import { get } from 'svelte/store';

type Raw = Record<string, unknown> & { videoId: string };

export interface HomeSources {
	history: VideoWatchHistory[];
	recommendations: { candidate: Candidate; raw: Raw }[];
	/** How many of the history's started videos have been asked for related videos so far. */
	seedsUsed?: number;
	at: number;
}

const TTL = 30 * 60 * 1000;
const SEEDS = 5;
const PER_SEED = 10;
const TAKEOUT_CHANNELS = 6;
const cache = new Map<string, { at: number; value: unknown }>();

async function cached<T>(key: string, fetch: () => Promise<T>, empty: T): Promise<T> {
	const hit = cache.get(key);
	if (hit && Date.now() - hit.at < TTL) return hit.value as T;
	try {
		const value = await fetch();
		if (Array.isArray(value) ? value.length : value) cache.set(key, { at: Date.now(), value });
		return value;
	} catch {
		// Every source may fail; Home does not wait for it.
		return empty;
	}
}

export function forgetSources(): void {
	cache.clear();
}

function startedVideos(history: readonly VideoWatchHistory[]): VideoWatchHistory[] {
	return history.filter((h) => h.lengthSeconds > 0 && h.progress / h.lengthSeconds >= 0.5);
}

/** The history and the recommendation lists; a failing source is an empty one. */
export async function loadSources(profile: Profile): Promise<HomeSources> {
	const history = await getWatchHistory().catch(() => [] as VideoWatchHistory[]);
	// First run without a Takeout: what the app watched stands in for it, once.
	await seedProfileFromHistory(history, {
		sync: syncProfile,
		read: () => get(feedProfileStore),
		update: updateProfile
	}).catch(() => false);
	profile = get(feedProfileStore) ?? profile;
	const seeds = startedVideos(history).slice(0, SEEDS);
	const recommendations: HomeSources['recommendations'] = [];
	const seen = new Set<string>();
	const add = (candidate: Candidate | undefined, raw: unknown) => {
		if (!candidate || seen.has(candidate.videoId)) return;
		seen.add(candidate.videoId);
		recommendations.push({ candidate, raw: raw as Raw });
	};
	const related = await Promise.all(
		seeds.map((seed) =>
			cached(
				`seed:${seed.videoId}`,
				async () => (await getVideoPage(seed.videoId)).recommendedVideos ?? [],
				[]
			).then((list) => ({ seed, list: list.slice(0, PER_SEED) }))
		)
	);
	// One from each seed in turn, so no single video owns the front.
	for (let i = 0; i < PER_SEED; i++)
		for (const { seed, list } of related) {
			const item = list[i];
			if (item) add(toCandidate(item, 'relatedRecent', seed.videoId), item);
		}
	// Popular is not asked for: most instances switch it off (the proxy answers 403 for it), and a
	// refusal is not remembered, so each Home build would ask again. Trending gives the same shelf.
	const [trending, takeout] = await Promise.all([
		cached('trending', () => getTrending(), []),
		takeoutChannelVideos(profile)
	]);
	for (const item of takeout) add(toCandidate(item, 'takeoutChannel'), item);
	for (const item of trending) add(toCandidate(item, 'trending'), item);
	return { history, recommendations, seedsUsed: SEEDS, at: Date.now() };
}

/**
 * The next few watched videos' related lists, for a Home that has scrolled to its end. Undefined
 * when there are none left; the caller then has nothing more to offer.
 */
export async function loadMoreSources(sources: HomeSources): Promise<HomeSources | undefined> {
	const used = sources.seedsUsed ?? SEEDS;
	const started = startedVideos(sources.history);
	const seeds = started.slice(used, used + SEEDS);
	if (!seeds.length) return undefined;
	const known = new Set(sources.recommendations.map((r) => r.candidate.videoId));
	const added: HomeSources['recommendations'] = [];
	const lists = await Promise.all(
		seeds.map((seed) =>
			cached(
				`seed:${seed.videoId}`,
				async () => (await getVideoPage(seed.videoId)).recommendedVideos ?? [],
				[]
			).then((list) => ({ seed, list: list.slice(0, PER_SEED) }))
		)
	);
	for (const { seed, list } of lists)
		for (const item of list) {
			const candidate = toCandidate(item, 'relatedRecent', seed.videoId);
			if (!candidate || known.has(candidate.videoId)) continue;
			known.add(candidate.videoId);
			added.push({ candidate, raw: item as Raw });
		}
	return {
		...sources,
		recommendations: [...sources.recommendations, ...added],
		seedsUsed: used + seeds.length
	};
}

/**
 * Videos the search API finds for a topic chip, remembered for the cache's 30 minutes. They join
 * the candidates as trending ones: the chip keeps only those that carry the topic.
 */
export async function loadTopicSources(topic: string): Promise<HomeSources['recommendations']> {
	const results = await cached(
		`topic:${topic}`,
		async () =>
			((await getSearch(topic, { type: 'video', sort_by: 'relevance' })) as unknown[]) ?? [],
		[] as unknown[]
	);
	const out: HomeSources['recommendations'] = [];
	for (const item of results) {
		const loose = item as { type?: string };
		if (loose.type !== 'video') continue;
		const candidate = toCandidate(item as Record<string, unknown>, 'trending');
		if (candidate) out.push({ candidate, raw: item as Raw });
	}
	return out;
}

/** Latest videos of the channels the Takeout says were watched but that are not subscribed to. */
async function takeoutChannelVideos(profile: Profile) {
	const now = Date.now();
	const known = Object.keys(profile.channels).filter((id) => 'tk' in profile.channels[id]);
	if (known.length === 0) return [];
	const subscribed = new Set(
		(await cached('subscriptions', () => getSubscriptions(), [])).map((s) => s.authorId)
	);
	const top = known
		.filter((id) => !subscribed.has(id))
		.map((id) => ({ id, score: affinityNorm(channelView(profile, id, now)) }))
		.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))
		.slice(0, TAKEOUT_CHANNELS);
	const lists = await Promise.all(
		top.map(({ id }) =>
			cached(
				`channel:${id}`,
				async () =>
					((await getChannelContent(id, { type: 'videos' })) as { videos?: unknown[] }).videos ??
					[],
				[]
			)
		)
	);
	return lists.flatMap((list) => list.slice(0, 5)) as Record<string, unknown>[];
}

export interface HomeResult {
	sections: Section[];
	raw: Map<string, Raw>;
	titles: Record<string, string>;
	channelNames: Record<string, string>;
}

export function buildHome(
	feed: readonly Record<string, unknown>[],
	sources: HomeSources | undefined,
	profile: Profile,
	options: { now: number; groupId?: string; topic?: string; extra?: HomeSources['recommendations'] }
): HomeResult {
	const raw = new Map<string, Raw>();
	const candidates: Candidate[] = [];
	for (const item of feed) {
		const candidate = toCandidate(item, 'subscription');
		if (!candidate) continue;
		if (!raw.has(candidate.videoId)) raw.set(candidate.videoId, item as Raw);
		candidates.push(candidate);
	}
	for (const { candidate, raw: item } of [
		...(sources?.recommendations ?? []),
		...(options.topic ? (options.extra ?? []) : [])
	]) {
		if (!raw.has(candidate.videoId)) raw.set(candidate.videoId, item);
		candidates.push(candidate);
	}
	const history = sources?.history ?? [];
	const progress: Record<string, number> = {};
	const partial: NonNullable<FeedContext['partial']> = [];
	const recentWatches: NonNullable<FeedContext['recentWatches']> = [];
	const titles: Record<string, string> = {};
	for (const h of history) {
		if (h.lengthSeconds <= 0) continue;
		const ratio = Math.min(1, h.progress / h.lengthSeconds);
		const at = new Date(h.watched).getTime();
		progress[h.videoId] = ratio;
		titles[h.videoId] = h.title;
		if (!h.authorId) continue;
		partial.push({
			videoId: h.videoId,
			title: h.title,
			channelId: h.authorId,
			progress: ratio,
			at
		});
		recentWatches.push({
			videoId: h.videoId,
			title: h.title,
			channelId: h.authorId,
			at,
			completion: ratio
		});
		if (!raw.has(h.videoId)) {
			raw.set(h.videoId, {
				type: 'video',
				videoId: h.videoId,
				title: h.title,
				author: h.author,
				authorId: h.authorId,
				lengthSeconds: h.lengthSeconds,
				videoThumbnails: [{ url: h.thumbnail, width: 320, height: 180 }],
				viewCountText: ''
			});
		}
	}
	const channelNames: Record<string, string> = {};
	for (const item of raw.values()) {
		const loose = item as { authorId?: string; author?: string };
		if (loose.authorId && loose.author) channelNames[loose.authorId] = loose.author;
	}
	const sections = buildFeed(candidates, profile, {
		now: options.now,
		groupId: options.groupId,
		topic: options.topic,
		progress,
		partial,
		recentWatches
	});
	return { sections, raw, titles, channelNames };
}
