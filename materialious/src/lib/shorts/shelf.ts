// The Shorts of the subscription feed, for the Home shelf and the vertical player. Pure (no
// stores), so it runs under `node --test`. Same source as the native app: Invidious has no
// Shorts recommendation stream, so the Shorts are the short clips already in the feed.
import { isShortItem } from '../filtering/shorts.js';

type FeedLike = {
	videoId?: string;
	type?: string;
	title?: string;
	lengthSeconds?: number;
	liveNow?: boolean;
	liveVideo?: boolean;
	isUpcoming?: boolean;
	premiereTimestamp?: number;
};

export const SHELF_MAX = 30;

/** Shorts in feed order, each video once. */
export function shortsOf<T extends object>(items: readonly T[], limit = SHELF_MAX): T[] {
	const seen = new Set<string>();
	const found: T[] = [];
	for (const item of items as readonly (T & FeedLike)[]) {
		if (found.length >= limit) break;
		if (!item.videoId || seen.has(item.videoId) || !isShortItem(item)) continue;
		seen.add(item.videoId);
		found.push(item);
	}
	return found;
}

/**
 * The feed's Shorts first, then the clips fetched from the subscribed channels, one list with
 * each video once. `extra` is already interleaved channel by channel.
 */
export function mergeShorts<T extends object>(
	feed: readonly T[],
	extra: readonly T[],
	limit = SHELF_MAX * 2
): T[] {
	const seen = new Set<string>();
	const out: T[] = [];
	for (const item of [...feed, ...extra] as (T & FeedLike)[]) {
		if (out.length >= limit) break;
		if (!item.videoId || seen.has(item.videoId)) continue;
		seen.add(item.videoId);
		out.push(item);
	}
	return out;
}

/** Each video once: a page can bring some of the one before again. */
export function withoutRepeats<T extends { videoId: string }>(items: readonly T[]): T[] {
	const seen = new Set<string>();
	return items.filter((item) => !seen.has(item.videoId) && !!seen.add(item.videoId));
}

/** Channel by channel, one clip each in turn, so no channel's clips run together. */
export function interleave<T>(lists: readonly (readonly T[])[], limit: number): T[] {
	const out: T[] = [];
	for (let index = 0; out.length < limit && lists.some((list) => index < list.length); index++)
		for (const list of lists) if (index < list.length && out.length < limit) out.push(list[index]);
	return out;
}

/** The feed without the clips that are in the shelf, so a clip is shown once. */
export function withoutShelved<T extends object>(
	items: readonly T[],
	shelf: readonly object[]
): T[] {
	if (shelf.length === 0) return [...items];
	const shelved = new Set((shelf as FeedLike[]).map((item) => item.videoId));
	return items.filter((item) => !shelved.has((item as FeedLike).videoId));
}

/** Where the pager starts: the clip asked for, else the first. */
export function startIndex(ids: readonly string[], wanted: string | null | undefined): number {
	const at = wanted ? ids.indexOf(wanted) : -1;
	return at < 0 ? 0 : at;
}
