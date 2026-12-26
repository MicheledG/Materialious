// How Home is put together from its sources, shared by every Home: the TV's rows, the web's new UI and the
// native Android app (which ports this file to Kotlin; the `home-*` golden vectors hold them to the same
// answer). Pure: no stores, no network, no clock.
import { ageOfText } from './age';
import { SEED_HALF_LIFE_DAYS, TAKEOUT_DEVICE } from './constants';
import { affinityNorm, channelView, decay, round6, type Profile } from './profile';
import type { Candidate, Source } from './rank';
import {
	buildFeed,
	type PartialWatch,
	type RecentWatch,
	type Section,
	type ShelfItem
} from './shelves';

/** A video of a subscription feed, a related list, a search or a channel, as the lists give it. */
export interface HomeItem {
	videoId?: string;
	title?: string;
	authorId?: string;
	type?: string;
	lengthSeconds?: number;
	/** Seconds since epoch, 0 or absent when the list does not say. */
	published?: number;
	/** The age in words ("2 days ago"), read when `published` is missing. */
	publishedText?: string;
	liveNow?: boolean;
	isUpcoming?: boolean;
	/** Views, or the viewers of a live; absent when the list does not say. */
	viewCount?: number;
	/**
	 * The platform's Short rule applied to a feed item (`isShortItem`): read for the subscription and
	 * Takeout channel sources, whose lists carry what the rule needs. Other sources go by their length.
	 */
	short?: boolean;
}

export interface HomeRecommendation {
	item: HomeItem;
	source: Source;
	/** The watched video a related item came from. */
	seedVideoId?: string;
	/** How many of the watched videos' lists hold it; absent means one. */
	seedCount?: number;
}

/** One entry of the watch history. */
export interface HomeHistoryEntry {
	videoId: string;
	title: string;
	authorId?: string;
	lengthSeconds: number;
	/** Seconds watched. */
	progressSeconds: number;
	/** Ms since epoch of the last watch. */
	watchedMs: number;
}

/** A video of a minute or less in a related, search or trending list is taken for a Short. */
export const RELATED_SHORT_MAX_SECONDS = 60;

/** The items of the first rows and the room before the first shelf: see `layoutHome`. */
export const HOME_HEAD = 8;
/** The Shorts shelf of a phone's Home comes after this many items of For you. */
export const SHORTS_AFTER = 24;
/** At most this many clips on the Shorts shelf. */
export const SHORTS_SHELF_MAX = 15;
/** The channels whose Shorts tabs feed the shelf. */
export const SHORTS_CHANNELS = 5;
/** The TV shows at most this many cards in a row. */
export const TV_ROW_LIMIT = 40;
/** Watched videos asked for related lists, and items taken from each list. */
export const RELATED_SEEDS = 5;
export const RELATED_PER_SEED = 15;
/** Takeout channels whose latest uploads join the candidates, and uploads taken from each. */
export const TAKEOUT_CHANNELS = 6;
export const TAKEOUT_PER_CHANNEL = 3;
/** A watched video counts as a seed from this completion on. */
export const SEED_MIN_PROGRESS = 0.5;

/** A video as an engine candidate; undefined without an id and a channel. */
export function toCandidate(
	item: HomeItem,
	source: Source,
	seedVideoId?: string,
	now?: number,
	seedCount?: number
): Candidate | undefined {
	if (!item.videoId || !item.authorId) return undefined;
	const published = typeof item.published === 'number' && item.published > 0 ? item.published : 0;
	const age = published || now === undefined ? null : ageOfText(item.publishedText);
	const length = item.lengthSeconds ?? 0;
	const feedItem = source === 'subscription' || source === 'takeoutChannel';
	return {
		videoId: item.videoId,
		title: item.title ?? '',
		channelId: item.authorId,
		publishedMs: published ? published * 1000 : age !== null ? now! - age : null,
		lengthSeconds: length,
		isLive: item.liveNow === true || item.isUpcoming === true || item.type === 'stream',
		viewCount:
			typeof item.viewCount === 'number' && Number.isFinite(item.viewCount) && item.viewCount >= 0
				? item.viewCount
				: null,
		// A related item does not say it is a Short; a video of a minute or less is taken for one.
		isShort: feedItem
			? item.short === true
			: item.type === 'shortVideo' || (length >= 1 && length <= RELATED_SHORT_MAX_SECONDS),
		source,
		...(seedVideoId ? { seedVideoId } : {}),
		...(seedCount && seedCount > 1 ? { seedCount } : {})
	};
}

/**
 * The watched videos Home asks for related lists, the most telling first: watched to half or more, recent, and from a
 * channel the viewer comes back to. One per channel, so an evening of highlights is one seed; no Shorts. Ties go
 * to the later watch, then the id. The other videos of a channel follow once every channel had its turn.
 */
export function relatedSeeds<T extends HomeHistoryEntry>(
	history: readonly T[],
	profile: Profile,
	now: number,
	count = RELATED_SEEDS,
	skip = 0
): T[] {
	const scored = history
		.filter(
			(h) =>
				h.lengthSeconds > RELATED_SHORT_MAX_SECONDS &&
				h.progressSeconds / h.lengthSeconds >= SEED_MIN_PROGRESS
		)
		.map((h) => ({
			h,
			score: round6(
				Math.min(1, h.progressSeconds / h.lengthSeconds) *
					decay(now - h.watchedMs, SEED_HALF_LIFE_DAYS) *
					(0.3 + 0.7 * affinityNorm(channelView(profile, h.authorId ?? '', now)))
			)
		}))
		.sort(
			(a, b) =>
				b.score - a.score ||
				b.h.watchedMs - a.h.watchedMs ||
				(a.h.videoId < b.h.videoId ? -1 : a.h.videoId > b.h.videoId ? 1 : 0)
		);
	const turns: T[][] = [];
	const taken = new Map<string, number>();
	for (const { h } of scored) {
		const channel = h.authorId || h.videoId;
		const turn = taken.get(channel) ?? 0;
		taken.set(channel, turn + 1);
		(turns[turn] ??= []).push(h);
	}
	return turns.flat().slice(skip, skip + count);
}

/**
 * The related lists of the seeds, one video from each in turn so no single seed owns the front, at most
 * `perSeed` from each, repeats dropped. Items without an id and a channel are skipped.
 */
export function interleaveRelated(
	lists: readonly { seedVideoId: string; items: readonly HomeItem[] }[],
	perSeed = RELATED_PER_SEED
): HomeRecommendation[] {
	const out: HomeRecommendation[] = [];
	const seen = new Set<string>();
	const counts = new Map<string, number>();
	for (const { items } of lists)
		for (const id of new Set(items.slice(0, perSeed).map((item) => item.videoId)))
			if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
	for (let i = 0; i < perSeed; i++)
		for (const { seedVideoId, items } of lists) {
			const item = items[i];
			if (!item || !toCandidate(item, 'relatedRecent', seedVideoId)) continue;
			if (seen.has(item.videoId!)) continue;
			seen.add(item.videoId!);
			const seedCount = counts.get(item.videoId!)!;
			out.push({
				item,
				source: 'relatedRecent',
				seedVideoId,
				...(seedCount > 1 ? { seedCount } : {})
			});
		}
	return out;
}

/**
 * The channels the Takeout says were watched but are not subscribed to, best affinity first (ties by id):
 * Home asks for their latest uploads.
 */
export function pickTakeoutChannels(
	profile: Profile,
	subscribed: ReadonlySet<string>,
	now: number,
	count = TAKEOUT_CHANNELS
): string[] {
	return Object.keys(profile.channels)
		.filter((id) => TAKEOUT_DEVICE in profile.channels[id] && !subscribed.has(id))
		.map((id) => ({ id, score: affinityNorm(channelView(profile, id, now)) }))
		.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1))
		.slice(0, count)
		.map((c) => c.id);
}

/**
 * The related candidates followed by the latest uploads of the Takeout channels (the first
 * `TAKEOUT_PER_CHANNEL` of each list, channel after channel) and then the trending list, repeats dropped.
 */
export function withTakeoutChannels(
	related: readonly HomeRecommendation[],
	takeoutLists: readonly (readonly HomeItem[])[],
	trending: readonly HomeItem[] = []
): HomeRecommendation[] {
	const out = [...related];
	const seen = new Set(related.map((r) => r.item.videoId!));
	for (const list of takeoutLists)
		for (const item of list.slice(0, TAKEOUT_PER_CHANNEL)) {
			if (!toCandidate(item, 'takeoutChannel') || seen.has(item.videoId!)) continue;
			seen.add(item.videoId!);
			out.push({ item, source: 'takeoutChannel' });
		}
	for (const item of trending) {
		if (!toCandidate(item, 'trending') || seen.has(item.videoId!)) continue;
		seen.add(item.videoId!);
		out.push({ item, source: 'trending' });
	}
	return out;
}

export interface HomeInput {
	feed: readonly HomeItem[];
	recommendations: readonly HomeRecommendation[];
	/** Added after the recommendations, for a topic chip only: what the search found for the topic. */
	extra?: readonly HomeRecommendation[];
	history: readonly HomeHistoryEntry[];
	profile: Profile;
	now: number;
	groupId?: string;
	topic?: string;
	/** videoId -> times its card was shown on this device without being opened. */
	seen?: Record<string, number>;
	/** Ids of the subscribed channels: their videos are exempt from the discovery floor. */
	subscribed?: readonly string[];
}

export interface HomeResult {
	sections: Section[];
	/** Title of every history entry that has a length, to word a "because you watched" reason. */
	titles: Record<string, string>;
}

/** The sections of Home: every source as candidates, the history as what is done and what to continue. */
export function assembleHome(input: HomeInput): HomeResult {
	const candidates: Candidate[] = [];
	for (const item of input.feed) {
		const candidate = toCandidate(item, 'subscription', undefined, input.now);
		if (candidate) candidates.push(candidate);
	}
	const extra = input.topic ? (input.extra ?? []) : [];
	for (const { item, source, seedVideoId, seedCount } of [...input.recommendations, ...extra]) {
		const candidate = toCandidate(item, source, seedVideoId, input.now, seedCount);
		if (candidate) candidates.push(candidate);
	}
	const progress: Record<string, number> = {};
	const partial: PartialWatch[] = [];
	const recentWatches: RecentWatch[] = [];
	const titles: Record<string, string> = {};
	for (const h of input.history) {
		if (h.lengthSeconds <= 0) continue;
		const ratio = Math.min(1, h.progressSeconds / h.lengthSeconds);
		progress[h.videoId] = ratio;
		titles[h.videoId] = h.title;
		if (!h.authorId) continue;
		partial.push({
			videoId: h.videoId,
			title: h.title,
			channelId: h.authorId,
			progress: ratio,
			watchedSeconds: Math.min(h.progressSeconds, h.lengthSeconds),
			remainingSeconds: Math.max(0, h.lengthSeconds - h.progressSeconds),
			at: h.watchedMs
		});
		recentWatches.push({
			videoId: h.videoId,
			title: h.title,
			channelId: h.authorId,
			at: h.watchedMs,
			completion: ratio
		});
	}
	const sections = buildFeed(candidates, input.profile, {
		now: input.now,
		titles,
		groupId: input.groupId,
		topic: input.topic,
		...(input.subscribed ? { subscribed: input.subscribed } : {}),
		...(input.seen ? { seen: input.seen } : {}),
		progress,
		partial,
		recentWatches
	});
	return { sections, titles };
}

/** The Shorts shelf: the latest clips of the first few channels, one from each in turn, repeats dropped. */
export function interleaveShorts(
	lists: readonly (readonly HomeItem[])[],
	max = SHORTS_SHELF_MAX
): HomeItem[] {
	const seen = new Set<string>();
	const out: HomeItem[] = [];
	for (let index = 0; out.length < max && lists.some((list) => index < list.length); index++) {
		for (const list of lists) {
			const item = list[index];
			if (!item?.videoId || seen.has(item.videoId)) continue;
			seen.add(item.videoId);
			out.push(item);
		}
	}
	return out;
}

/** Where a phone's Home puts what: Continue first, then the head of For you, the shelves, the rest. */
export type Block =
	| { kind: 'grid'; items: ShelfItem[] }
	| { kind: 'shorts' }
	| {
			kind: 'shelf';
			section: Exclude<Section, { kind: 'forYou' | 'group' }>;
			items: ShelfItem[];
	  };

/**
 * The page order of a vertical Home: Continue, the top of For you, the shelves (Because you watched,
 * digests, Explore), then the rest of For you, with the Shorts shelf after `shortsAfter` items of it when
 * there are Shorts to show. The engine returns For you whole; the shelves would sit below a hundred cards.
 */
export function layoutHome(
	sections: readonly Section[],
	options: { head?: number; shortsAfter?: number; shorts?: boolean } = {}
): Block[] {
	const head = options.head ?? HOME_HEAD;
	const blocks: Block[] = [];
	const items = sections
		.filter((s) => s.kind === 'forYou' || s.kind === 'group')
		.flatMap((s) => s.items);
	for (const s of sections)
		if (s.kind === 'continue' && s.items.length)
			blocks.push({ kind: 'shelf', section: s, items: s.items });
	if (items.length) blocks.push({ kind: 'grid', items: items.slice(0, head) });
	for (const s of sections) {
		if ((s.kind === 'because' || s.kind === 'digest' || s.kind === 'explore') && s.items.length)
			blocks.push({ kind: 'shelf', section: s, items: s.items });
	}
	const after = options.shorts ? Math.max(head, options.shortsAfter ?? SHORTS_AFTER) : undefined;
	if (after !== undefined) {
		if (items.length > head) blocks.push({ kind: 'grid', items: items.slice(head, after) });
		blocks.push({ kind: 'shorts' });
		if (items.length > after) blocks.push({ kind: 'grid', items: items.slice(after) });
	} else if (items.length > head) blocks.push({ kind: 'grid', items: items.slice(head) });
	return blocks;
}

/** A row of the TV's Home. */
export type TvRow =
	| { kind: 'forYou'; items: ShelfItem[] }
	| { kind: 'shorts' }
	| { kind: 'continue'; items: ShelfItem[] }
	| { kind: 'because'; seed: { videoId: string; title: string }; items: ShelfItem[] }
	| { kind: 'digest'; channelId: string; items: ShelfItem[] }
	| { kind: 'explore'; items: ShelfItem[] }
	| { kind: 'topic'; items: ShelfItem[] };

/**
 * The rows of a horizontal Home, as on YouTube TV: For you, Shorts, Continue, the shelves in the order the
 * engine built them. A topic chip is one row of its own. Empty rows are left out.
 */
export function tvRows(sections: readonly Section[], options: { shorts?: boolean } = {}): TvRow[] {
	const rows: TvRow[] = [];
	const shelves: TvRow[] = [];
	let forYou: TvRow | undefined;
	let continuing: TvRow | undefined;
	let topic = false;
	for (const s of sections) {
		if (!s.items.length) continue;
		if (s.kind === 'forYou') forYou = { kind: 'forYou', items: s.items };
		else if (s.kind === 'continue') continuing = { kind: 'continue', items: s.items };
		else if (s.kind === 'group') {
			topic = true;
			shelves.push({ kind: 'topic', items: s.items });
		} else if (s.kind === 'because')
			shelves.push({ kind: 'because', seed: s.seed, items: s.items });
		else if (s.kind === 'digest')
			shelves.push({ kind: 'digest', channelId: s.channelId, items: s.items });
		else shelves.push({ kind: 'explore', items: s.items });
	}
	// A topic chip lists the topic alone.
	if (topic) return shelves;
	if (forYou) rows.push(forYou);
	if (options.shorts) rows.push({ kind: 'shorts' });
	if (continuing) rows.push(continuing);
	rows.push(...shelves);
	return rows;
}
