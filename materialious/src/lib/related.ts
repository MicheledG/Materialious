// The related-videos list of the watch page: a first page, then "Show more".
import type { VideoBase, VideoPlay } from '#lib/api/model';

export const RELATED_PAGE_SIZE = 20;

/** `more` without what `existing` already lists, in order. */
export function appendNew(existing: readonly VideoBase[], more: readonly VideoBase[]): VideoBase[] {
	const seen = new Set(existing.map((video) => video.videoId));
	const added: VideoBase[] = [];
	for (const video of more) {
		if (seen.has(video.videoId)) continue;
		seen.add(video.videoId);
		added.push(video);
	}
	return added;
}

/** Whether a "Show more" button has anything behind it. */
export function hasMoreRelated(
	loaded: number,
	visible: number,
	canFetch: boolean,
	exhausted: boolean
): boolean {
	return visible < loaded || (canFetch && !exhausted);
}

/** Next page from YouTube's continuation; only the YouTube.js backend has one. */
export async function fetchMoreRelated(video: VideoPlay): Promise<VideoBase[]> {
	if (!video.ytjs) return [];
	const { loadMoreRecommended } = await import('#lib/api/youtubejs/related');
	return loadMoreRecommended(video.ytjs.video);
}
