// Author, view count and publish date of a watch page.
//
// `video.basic_info` is built from the page's own WEB /player response. When that answer is the
// bot wall (the case where the plain clients supply the streams) it has no video details at all:
// no author, no channel id, no view count. The same facts are in the /next response (the owner
// row, the primary info), which the page always asks for, so they are read from there whenever
// the player response lacks them.

type TextLike = { toString(): string } | null | undefined;

/** The slice of youtube.js' `VideoInfo` this reads, so a test can hand it plain objects. */
export interface WatchMetaSource {
	basic_info: {
		author?: string;
		channel_id?: string;
		view_count?: number;
	};
	primary_info?: {
		view_count?: {
			original_view_count?: number;
			view_count?: TextLike;
			short_view_count?: TextLike;
		} | null;
		published?: TextLike;
	} | null;
	secondary_info?: {
		owner?: {
			author?: { name?: string; id?: string };
		} | null;
	} | null;
}

export interface WatchMeta {
	author: string;
	channelId: string;
	viewCount: number;
	viewCountText: string;
	/** Seconds since the epoch, 0 when unknown. */
	published: number;
	publishedText: string;
}

function digitsOf(text: string): number {
	const digits = text.replace(/[^\d]/g, '');
	return digits ? Number(digits) : NaN;
}

/** `publishDate`: the player response's microformat date, when it has one. */
export function watchMetaOf(video: WatchMetaSource, publishDate?: string): WatchMeta {
	const owner = video.secondary_info?.owner?.author;
	const author = video.basic_info.author || owner?.name || '';
	const channelId = video.basic_info.channel_id || owner?.id || '';

	const counts = video.primary_info?.view_count;
	const viewLabel = counts?.view_count?.toString() ?? '';
	let viewCount = Number(video.basic_info.view_count || 0);
	if (!viewCount) {
		// For a video that is not live YouTube sends an original count of 0 beside the real label.
		viewCount = counts?.original_view_count || digitsOf(viewLabel);
		if (!Number.isFinite(viewCount)) viewCount = 0;
	}
	const viewCountText = video.basic_info.view_count
		? String(video.basic_info.view_count)
		: viewLabel || counts?.short_view_count?.toString() || String(viewCount);

	const publishedText = video.primary_info?.published?.toString() ?? '';
	let stamp = Date.parse(publishDate ?? '');
	if (Number.isNaN(stamp)) stamp = Date.parse(publishedText);
	const published = Number.isNaN(stamp) ? 0 : Math.floor(stamp / 1000);

	return { author, channelId, viewCount, viewCountText, published, publishedText };
}
