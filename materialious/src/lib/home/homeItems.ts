// Feed items as rank candidates, and the ranked list back as feed items. Pure.
import { isShortItem } from '../filtering/shorts.js';
import { rankHome, type RankCandidate, type RankOptions, type RankSignals } from './homeRanker.js';

export type HomeFeedChip = 'all' | 'today' | 'live' | 'videos';

interface LooseItem {
	videoId?: string;
	authorId?: string;
	type?: string;
	title?: string;
	lengthSeconds?: number;
	published?: number | string;
	liveNow?: boolean;
	isUpcoming?: boolean;
	premiereTimestamp?: number;
}

export function subscriptionCandidate(item: LooseItem): RankCandidate | undefined {
	if (!item.videoId) return undefined;
	const published = typeof item.published === 'number' ? item.published : 0;
	return {
		videoId: item.videoId,
		channelId: item.authorId ?? '',
		publishedSeconds: published,
		isShort: isShortItem(item),
		isLive: item.liveNow === true || item.isUpcoming === true || item.type === 'stream',
		recommended: false
	};
}

/**
 * The Home order for a chip. Subscriptions come from the feed, recommendations arrive on their own; a chip
 * narrows both. Returns the ids in order; the caller maps them back to its items.
 */
export function homeOrder(
	subscriptions: readonly LooseItem[],
	recommendations: readonly RankCandidate[],
	signals: RankSignals,
	chip: HomeFeedChip,
	nowSeconds: number
): string[] {
	const subs = subscriptions
		.map(subscriptionCandidate)
		.filter((c): c is RankCandidate => !!c)
		.filter((c) => chipAccepts(c, chip, nowSeconds));
	const recs = recommendations.filter((c) => chipAccepts(c, chip, nowSeconds));
	const options: Partial<RankOptions> = {
		maxLive: chip === 'live' ? Number.MAX_SAFE_INTEGER : 1,
		allowShorts: false
	};
	return rankHome(subs, recs, nowSeconds, signals, options).map((c) => c.videoId);
}

const DAY = 24 * 3600;

function chipAccepts(c: RankCandidate, chip: HomeFeedChip, nowSeconds: number): boolean {
	switch (chip) {
		case 'today':
			return c.publishedSeconds > 0 && nowSeconds - c.publishedSeconds < DAY;
		case 'live':
			return c.isLive;
		default:
			return true;
	}
}
