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

/** Channels with something new in the last two days, for the ring in the strip. */
export function channelsWithNewVideos(
	items: readonly FeedVideo[],
	nowSeconds: number
): Set<string> {
	const ids = new Set<string>();
	for (const item of items) {
		if (
			item.authorId &&
			typeof item.published === 'number' &&
			nowSeconds - item.published < 2 * DAY_SECONDS
		) {
			ids.add(item.authorId);
		}
	}
	return ids;
}
