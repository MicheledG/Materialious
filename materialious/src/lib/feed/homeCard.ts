import type { ThumbnailVideo } from '#lib/thumbnail';

/** What a card on Home can do, besides opening: the actions of its menu and the signals it sends. */
export interface HomeCardActions {
	notInterested: (video: ThumbnailVideo) => void;
	dontRecommendChannel: (video: ThumbnailVideo) => void;
	why: (video: ThumbnailVideo) => void;
	showMore: (video: ThumbnailVideo) => void;
	showLess: (video: ThumbnailVideo) => void;
	/** Whether the channel is already on More often / Less often. */
	priority: (channelId: string) => 'more' | 'normal' | 'less' | 'never';
}
