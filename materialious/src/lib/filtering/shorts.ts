// Which feed items are Shorts. Pure (no stores), so it runs under `node --test`.
// The Android native app (core/network FeedVideo.isShort) applies the same rule.

/** Invidious tags every subscription-feed item `shortVideo`, so only the length can tell. */
export const SHORT_MAX_SECONDS = 60;
/** Shorts may run up to three minutes; past a minute the title must say so. */
export const SHORT_HASHTAG_MAX_SECONDS = 180;

const SHORT_HASHTAG = /(^|[\s(\[])#shorts?(?![\p{L}\p{N}_])/iu;

type ShortCandidate = {
	type?: string;
	title?: string;
	lengthSeconds?: number;
	liveNow?: boolean;
	liveVideo?: boolean;
	isUpcoming?: boolean;
	premiereTimestamp?: number;
};

/**
 * Signals, strongest first:
 * - no length at all (the shorts tab and search results carry none);
 * - `shortVideo` with a length of at most a minute;
 * - `#shorts` in the title, up to three minutes.
 * Live streams, upcoming streams and premieres are never Shorts. A bare
 * "under three minutes" rule is not used: it would hide ordinary short videos.
 */
export function isShortItem(item: ShortCandidate): boolean {
	if (typeof item.lengthSeconds !== 'number') return false;
	if (item.type === 'stream' || item.liveNow || item.liveVideo || item.isUpcoming) return false;
	if (item.premiereTimestamp) return false;

	const length = item.lengthSeconds;
	if (length === 0) return true;
	if (item.type === 'shortVideo' && length <= SHORT_MAX_SECONDS) return true;
	return (
		length <= SHORT_HASHTAG_MAX_SECONDS &&
		typeof item.title === 'string' &&
		SHORT_HASHTAG.test(item.title)
	);
}
