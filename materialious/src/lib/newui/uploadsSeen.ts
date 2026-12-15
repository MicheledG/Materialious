// When each channel's page was last opened, so the ring in the Subscriptions strip clears once its
// new uploads have been looked at. Per account, like the feed profile.
import { writable, type Writable } from 'svelte/store';
import { persist } from '@macfja/svelte-persistent-store';
import { createStorage } from '#lib/stores/storage';

export const uploadsSeen: Writable<Record<string, number>> = persist(
	writable<Record<string, number>>({}),
	createStorage(),
	'uploadsSeen'
);

export function markChannelSeen(channelId: string, nowSeconds = Math.floor(Date.now() / 1000)) {
	if (!channelId) return;
	uploadsSeen.update((seen) => ({ ...seen, [channelId]: nowSeconds }));
}
