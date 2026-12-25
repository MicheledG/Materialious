// When each channel's page was last opened, so the ring in the Subscriptions strip clears once its
// new uploads have been looked at. Per account, like the feed profile.
import { writable, type Writable } from 'svelte/store';
import { persist } from '@macfja/svelte-persistent-store';
import { createStorage, onPersonalDataErased } from '#lib/stores/storage';

export const uploadsSeen: Writable<Record<string, number>> = persist(
	writable<Record<string, number>>({}),
	createStorage(),
	'uploadsSeen'
);

export function markChannelSeen(channelId: string, nowSeconds = Math.floor(Date.now() / 1000)) {
	if (!channelId) return;
	uploadsSeen.update((seen) => ({ ...seen, [channelId]: nowSeconds }));
}

/**
 * The newest upload (seconds) the loaded feed has shown for each channel, kept so the channel
 * order can use it where the feed is not loaded (the rail, the TV list).
 */
export const channelLatest: Writable<Record<string, number>> = persist(
	writable<Record<string, number>>({}),
	createStorage(),
	'channelLatest'
);

onPersonalDataErased(() => {
	uploadsSeen.set({});
	channelLatest.set({});
});

export function rememberLatest(
	videos: readonly { authorId?: string; published?: number | string }[]
) {
	channelLatest.update((known) => {
		let next = known;
		for (const video of videos) {
			if (!video.authorId || typeof video.published !== 'number') continue;
			if (video.published > (next[video.authorId] ?? 0)) {
				if (next === known) next = { ...known };
				next[video.authorId] = video.published;
			}
		}
		return next;
	});
}
