// Home's inputs: the subscription feed, the lists the engine draws recommendations from, and the history.
// What is done with them (candidates, the sections, the order of the page) is the engine's `home.ts`.
import {
	getChannelContent,
	getFeed,
	getRelatedVideos,
	getSearch,
	getSubscriptions,
	getWatchHistory
} from '#lib/api/index';
import type { VideoWatchHistory } from '#lib/api/model';
import { isShortItem } from '../filtering/shorts.js';
import {
	assembleHome,
	interleaveRelated,
	pickTakeoutChannels,
	RELATED_PER_SEED,
	RELATED_SEEDS,
	relatedSeeds,
	toCandidate,
	withTakeoutChannels,
	type HomeHistoryEntry,
	type HomeItem,
	type HomeRecommendation
} from './engine/home';
import type { Profile } from './engine/profile';
import type { Section } from './engine/shelves';
import { carriesCompanion, topicCompanion, topicQuery } from './engine/chips';
import { seedProfileFromHistory } from './historySeed';
import { feedProfileStore, feedSeenStore, syncProfile, updateProfile } from './profileStore';
import { seenCounts } from './seen';
import { get } from 'svelte/store';

type Raw = Record<string, unknown> & { videoId: string };

export interface HomeSources {
	history: VideoWatchHistory[];
	/** Every suggestion with the item as its list gave it, the source it came from and the video it relates to. */
	recommendations: (HomeRecommendation & { item: Raw })[];
	/** The next pages of the subscription feed: the first one alone spans little more than a day. */
	older: Record<string, unknown>[];
	/** How many of the history's started videos have been asked for related videos so far. */
	seedsUsed?: number;
	at: number;
}

/** Feed pages joined to the first one, of FEED_PAGE videos each. */
const OLDER_PAGES = [2, 3];
const FEED_PAGE = 100;

const TTL = 30 * 60 * 1000;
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

/** The ids of the channels the account follows, remembered with the other lists: Home's discovery floor spares them. */
export async function loadSubscribedIds(): Promise<string[]> {
	return (await cached('subscriptions', () => getSubscriptions(), [])).map((s) => s.authorId);
}

export function forgetSources(): void {
	cache.clear();
}

/** The history as the engine reads it. */
function historyOf(history: readonly VideoWatchHistory[]): HomeHistoryEntry[] {
	return history.map((h) => ({
		videoId: h.videoId,
		title: h.title,
		authorId: h.authorId,
		lengthSeconds: h.lengthSeconds,
		progressSeconds: h.progress,
		watchedMs: new Date(h.watched).getTime()
	}));
}

/** A list's items with the platform's Short rule applied, which the engine reads for feed items. */
function withShort<T extends object>(item: T): T & { short: boolean } {
	return { ...item, short: isShortItem(item) };
}

async function relatedOf(seeds: readonly VideoWatchHistory[]) {
	return Promise.all(
		seeds.map((seed) =>
			cached<Awaited<ReturnType<typeof getRelatedVideos>> | undefined>(
				`seed:${seed.videoId}`,
				() => getRelatedVideos(seed.videoId),
				undefined
			).then((list) => ({
				seedVideoId: seed.videoId,
				items: (list ?? []).slice(0, RELATED_PER_SEED) as unknown as Raw[],
				failed: !list
			}))
		)
	);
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
	const entries = historyOf(history);
	const seeds = relatedSeeds(entries, profile, Date.now()).map((e) =>
		history.find((h) => h.videoId === e.videoId)!
	);
	// Neither trending nor popular is asked for: what everyone watches is no reason to show it to this viewer.
	const [lists, takeout, ...older] = await Promise.all([
		relatedOf(seeds),
		takeoutChannelVideos(profile),
		...OLDER_PAGES.map((page) =>
			cached(
				`feed:${page}`,
				async () => (await getFeed(FEED_PAGE, page)).videos as unknown as Record<string, unknown>[],
				[]
			)
		)
	]);
	const recommendations = withTakeoutChannels(
		interleaveRelated(lists),
		takeout.map((l) => l.map(withShort))
	);
	return {
		history,
		recommendations: recommendations as HomeSources['recommendations'],
		older: older.flat(),
		seedsUsed: RELATED_SEEDS,
		at: Date.now()
	};
}

/**
 * The next few watched videos' related lists, for a Home that has scrolled to its end. Undefined
 * when there are none left; the caller then has nothing more to offer. Throws when none of the lists
 * answers, so that the same videos are asked again.
 */
export async function loadMoreSources(sources: HomeSources): Promise<HomeSources | undefined> {
	const used = sources.seedsUsed ?? RELATED_SEEDS;
	const started = relatedSeeds(
		historyOf(sources.history),
		get(feedProfileStore),
		Date.now(),
		RELATED_SEEDS,
		used
	);
	const seeds = started.map((e) => sources.history.find((h) => h.videoId === e.videoId)!);
	if (!seeds.length) return undefined;
	const lists = await relatedOf(seeds);
	if (lists.every((list) => list.failed)) throw new Error('No related list answered');
	const known = new Set(sources.recommendations.map((r) => r.item.videoId));
	const added: HomeSources['recommendations'] = [];
	for (const { seedVideoId, items } of lists)
		for (const item of items) {
			if (!toCandidate(item, 'relatedRecent', seedVideoId) || known.has(item.videoId)) continue;
			known.add(item.videoId);
			added.push({ item, source: 'relatedRecent', seedVideoId });
		}
	return {
		...sources,
		recommendations: [...sources.recommendations, ...added],
		seedsUsed: used + seeds.length
	};
}

/** A video the viewer watched or whose channel they follow. */
export type KnownVideo = { title: string; author?: string };

/**
 * Videos the search API finds for a topic chip, remembered for the cache's 30 minutes. They join
 * the candidates as trending ones: the chip keeps only those that carry the topic.
 */
export async function loadTopicSources(
	topic: string,
	known: readonly KnownVideo[] = []
): Promise<HomeSources['recommendations']> {
	const query = topicQuery(topic, known);
	const results = await cached(
		`topic:${query}`,
		async () =>
			((await getSearch(query, { type: 'video', sort_by: 'relevance' })) as unknown[]) ?? [],
		[] as unknown[]
	);
	const out: HomeSources['recommendations'] = [];
	for (const item of results) {
		const loose = item as { type?: string };
		if (loose.type !== 'video') continue;
		if (toCandidate(item as Raw, 'trending')) out.push({ item: item as Raw, source: 'trending' });
	}
	return out;
}

/** The latest uploads of the Takeout channels that are not subscribed to, one list per channel. */
async function takeoutChannelVideos(profile: Profile): Promise<Raw[][]> {
	const known = Object.keys(profile.channels).filter((id) => 'tk' in profile.channels[id]);
	if (known.length === 0) return [];
	const subscribed = new Set(
		(await cached('subscriptions', () => getSubscriptions(), [])).map((s) => s.authorId)
	);
	const top = pickTakeoutChannels(profile, subscribed, Date.now());
	return Promise.all(
		top.map((id) =>
			cached(
				`channel:${id}`,
				async () =>
					((await getChannelContent(id, { type: 'videos' })) as { videos?: unknown[] }).videos ??
					[],
				[]
			).then((list) => list as Raw[])
		)
	);
}

export interface HomeResult {
	sections: Section[];
	raw: Map<string, Raw>;
	titles: Record<string, string>;
	channelNames: Record<string, string>;
}

export function buildHome(
	firstPage: readonly Record<string, unknown>[],
	sources: HomeSources | undefined,
	profile: Profile,
	options: {
		now: number;
		groupId?: string;
		topic?: string;
		extra?: HomeSources['recommendations'];
		subscribed?: readonly string[];
	}
): HomeResult {
	const known = new Set(firstPage.map((item) => item.videoId));
	const feed = [...firstPage, ...(sources?.older ?? []).filter((item) => !known.has(item.videoId))];
	const raw = new Map<string, Raw>();
	const items = feed.map((item) => withShort(item) as HomeItem);
	for (const item of feed)
		if (typeof item.videoId === 'string' && !raw.has(item.videoId))
			raw.set(item.videoId, item as Raw);
	const history = sources?.history ?? [];
	// Outside the subscriptions a topic's words alone find other subjects: "grand prix" is also a film of 1966.
	const companion = options.topic
		? topicCompanion(options.topic, [...history, ...feed] as unknown as KnownVideo[])
		: undefined;
	const fits = ({ item }: { item: Raw }) =>
		!companion || carriesCompanion(item as unknown as KnownVideo, companion);
	const recommendations = (sources?.recommendations ?? []).filter(fits);
	const extra = options.topic ? (options.extra ?? []).filter(fits) : [];
	for (const { item } of [...recommendations, ...extra])
		if (!raw.has(item.videoId)) raw.set(item.videoId, item);
	// The subscription feed holds only followed channels' videos, so its authors are followed whatever the list says.
	const subscribed = new Set(options.subscribed ?? []);
	for (const item of feed) {
		const author = (item as { authorId?: unknown }).authorId;
		if (typeof author === 'string' && author) subscribed.add(author);
	}
	const { sections, titles } = assembleHome({
		feed: items,
		recommendations,
		extra: options.topic ? extra : options.extra,
		history: historyOf(history),
		profile,
		seen: seenCounts(get(feedSeenStore) ?? {}, options.now),
		now: options.now,
		groupId: options.groupId,
		topic: options.topic,
		subscribed: [...subscribed].sort()
	});
	for (const h of history) {
		if (h.lengthSeconds <= 0 || !h.authorId || raw.has(h.videoId)) continue;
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
	const channelNames: Record<string, string> = {};
	for (const item of raw.values()) {
		const loose = item as { authorId?: string; author?: string };
		if (loose.authorId && loose.author) channelNames[loose.authorId] = loose.author;
	}
	return { sections, raw, titles, channelNames };
}
