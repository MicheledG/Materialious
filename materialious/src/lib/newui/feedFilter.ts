// The chips above the feed. Pure, so it runs under `node --test`.
import { isShortItem } from '../filtering/shorts.js';

export type FeedChip = 'all' | 'today' | 'live' | 'videos';

export const feedChips: readonly FeedChip[] = ['all', 'today', 'live', 'videos'];

type FeedVideo = {
	type?: string;
	title?: string;
	lengthSeconds?: number;
	isUpcoming?: boolean;
	premiereTimestamp?: number;
	published?: number;
	liveNow?: boolean;
	author?: string;
	authorId?: string;
};

const DAY_SECONDS = 24 * 60 * 60;

export function filterFeed<T extends FeedVideo>(
	items: readonly T[],
	chip: FeedChip,
	nowSeconds: number
): T[] {
	switch (chip) {
		case 'today':
			return items.filter(
				(item) => typeof item.published === 'number' && nowSeconds - item.published < DAY_SECONDS
			);
		case 'live':
			return items.filter((item) => item.liveNow === true || item.type === 'stream');
		case 'videos':
			return items.filter((item) => !isShortItem(item));
		default:
			return [...items];
	}
}

/**
 * Channels with an upload from the last two days that the owner has not seen yet, for the ring in
 * the strip. `seen` maps a channel to the time (seconds) its page was last opened; an upload
 * older than that is seen.
 */
export function channelsWithNewVideos(
	items: readonly FeedVideo[],
	nowSeconds: number,
	seen: Readonly<Record<string, number>> = {}
): Set<string> {
	const ids = new Set<string>();
	for (const item of items) {
		if (
			item.authorId &&
			typeof item.published === 'number' &&
			nowSeconds - item.published < 2 * DAY_SECONDS &&
			item.published > (seen[item.authorId] ?? 0)
		) {
			ids.add(item.authorId);
		}
	}
	return ids;
}

/** The channels with something new first, each group in its given order. */
export function newFirst<T extends { authorId: string }>(
	channels: readonly T[],
	fresh: ReadonlySet<string>
): T[] {
	return [
		...channels.filter((channel) => fresh.has(channel.authorId)),
		...channels.filter((channel) => !fresh.has(channel.authorId))
	];
}
