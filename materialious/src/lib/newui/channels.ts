import { derived, writable } from 'svelte/store';
import { getSubscriptions } from '#lib/api/index';
import type { Subscription } from '#lib/api/model';
import { avatarFromChannelId } from '#lib/thumbnail';
import { feedProfileStore } from '#lib/feed/profileStore';
import { subscriptionsOrder } from '#lib/stores/interface';
import { orderSubscribed } from './subscriptionChannels';
import { channelLatest, uploadsSeen } from './uploadsSeen';

/** The channels the signed-in account follows: the strip on phones, the rail on desktop. */
export const subscribedChannels = writable<Subscription[]>([]);

/** Whether an empty list says anything yet. */
export const subscribedStatus = writable<'loading' | 'ready' | 'failed'>('loading');

/** The same channels in the order the owner chose (Most relevant by default). */
export const orderedChannels = derived(
	[subscribedChannels, subscriptionsOrder, feedProfileStore, channelLatest, uploadsSeen],
	([channels, mode, profile, latest, seen]) =>
		orderSubscribed(channels, mode, profile, latest, seen, Date.now())
);

/**
 * Avatar URL per channel id, from the avatar cache the old interface fills too
 * (`associateAvatar`, kept a month). The subscription list carries names only.
 */
export const channelAvatarUrls = writable<Record<string, string>>({});

let loading: Promise<void> | undefined;

/** Reads the cached avatars only; a channel without one keeps its letter. Nothing is fetched. */
async function readAvatars(channels: Subscription[]): Promise<void> {
	const known: Record<string, string> = {};
	for (const { authorId } of channels) {
		const url = await avatarFromChannelId(authorId);
		if (url) known[authorId] = url;
	}
	channelAvatarUrls.update((urls) => ({ ...urls, ...known }));
}

export function loadSubscribedChannels(force = false): Promise<void> {
	if (loading && !force) return loading;
	subscribedStatus.set('loading');
	loading = getSubscriptions()
		.then((channels) => {
			const sorted = [...channels].sort((a, b) =>
				a.author.localeCompare(b.author, undefined, { sensitivity: 'base' })
			);
			subscribedChannels.set(sorted);
			subscribedStatus.set('ready');
			void readAvatars(sorted);
		})
		.catch(() => {
			// What was read before stays, and the next page that needs the list asks again.
			loading = undefined;
			subscribedStatus.set('failed');
		});
	return loading;
}

export function clearSubscribedChannels(): void {
	loading = undefined;
	subscribedChannels.set([]);
	subscribedStatus.set('loading');
}
