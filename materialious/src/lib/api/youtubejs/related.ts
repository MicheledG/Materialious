import type { Thumbnail, VideoBase } from '#lib/api/model';
import { convertToSeconds } from '#lib/time';
import { YT, YTNodes } from 'youtubei.js';
import { getInnertube } from '.';
import { allBadges, badgesOf, lockupStats, overlaysOf, recommendationsOf } from './lockup';
import { jointByline } from './originalTitles';

type WatchNextFeed = YT.VideoInfo['watch_next_feed'];

/** The videos of a watch page's recommendation feed; other cards are skipped. */
export function recommendationVideosOf(feed: WatchNextFeed): VideoBase[] {
	const videos: VideoBase[] = [];
	recommendationsOf(feed).forEach((recommended) => {
		if (
			!recommended.is(YTNodes.LockupView) ||
			recommended.content_type !== 'VIDEO' ||
			!recommended.metadata ||
			!recommended.content_image?.is(YTNodes.ThumbnailView) ||
			!Array.isArray(recommended.metadata.metadata?.metadata_rows) ||
			recommended.metadata.metadata.metadata_rows.length < 2
		)
			return;

		let lengthSeconds: number = 0;
		overlaysOf(recommended.content_image).forEach((overlay) => {
			if (overlay.is(YTNodes.ThumbnailBottomOverlayView)) {
				badgesOf(overlay).forEach((badge) => {
					if (
						badge.is(YTNodes.ThumbnailBadgeView) &&
						badge.badge_style === 'THUMBNAIL_OVERLAY_BADGE_STYLE_DEFAULT'
					) {
						lengthSeconds = convertToSeconds(badge.text);
					}
				});
			}
		});

		const rows = recommended.metadata.metadata.metadata_rows;
		const stats = lockupStats(
			rows.map((row) => (row.metadata_parts ?? []).map((part) => part.text?.text ?? '')).slice(1),
			allBadges(overlaysOf(recommended.content_image))
		);
		const viewCountText = (rows[1]?.metadata_parts?.[0]?.text?.text ?? '').split(' ')[0];
		// The second metadata part of the views row is the age: "3 days ago".
		const publishedText = rows[1]?.metadata_parts?.[1]?.text?.text ?? '';

		videos.push({
			...(publishedText ? { publishedText } : {}),
			videoThumbnails: (recommended?.content_image.image as Thumbnail[]) || [],
			videoId: recommended.content_id ?? '',
			title: recommended.metadata?.title?.toString() ?? '',
			viewCountText,
			...(stats.viewCount !== undefined ? { viewCount: stats.viewCount } : {}),
			...(stats.liveNow ? { liveNow: true } : {}),
			...(stats.isUpcoming ? { isUpcoming: true } : {}),
			author: recommended.metadata?.image?.is(YTNodes.AvatarStackView)
				? jointByline(rows[0]?.metadata_parts?.[0]?.text?.text ?? '')
				: (rows[0]?.metadata_parts?.[0]?.text?.text ?? ''),
			lengthSeconds,
			authorId:
				recommended.metadata?.image?.renderer_context?.command_context?.on_tap?.payload?.browseId ||
				'',
			type: 'video'
		});
	});
	return videos;
}

/**
 * The videos YouTube shows beside `videoId`, from the watch page's `/next` alone: no stream lookup,
 * no playback token and no player script, which a full page load of the video would cost.
 */
export async function getRelatedYTjs(videoId: string): Promise<VideoBase[]> {
	const innertube = await getInnertube();
	const next = await innertube.actions.execute('/next', { videoId });
	const empty = { ...next, data: {} } as typeof next;
	return recommendationVideosOf(
		new YT.VideoInfo([empty, next], innertube.actions, '').watch_next_feed
	);
}

/** The next page of recommendations, or none when YouTube has no more. */
export async function loadMoreRecommended(video: YT.VideoInfo): Promise<VideoBase[]> {
	try {
		await video.getWatchNextContinuation();
	} catch {
		return [];
	}
	return recommendationVideosOf(video.watch_next_feed);
}
