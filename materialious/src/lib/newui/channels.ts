import { writable } from 'svelte/store';
import { getChannel, getSubscriptions } from '#lib/api/index';
import type { Subscription } from '#lib/api/model';
import { avatarFromChannelId } from '#lib/thumbnail';

/** The channels the signed-in account follows: the strip on phones, the rail on desktop. */
export const subscribedChannels = writable<Subscription[]>([]);

/**
 * Avatar URL per channel id, from the avatar cache the old interface fills too
 * (`associateAvatar`, kept a month). The subscription list carries names only.
 */
export const channelAvatarUrls = writable<Record<string, string>>({});

let loading: Promise<void> | undefined;
let filling = false;

/**
 * Reads cached avatars, then fetches the missing ones one channel at a time
 * (fetching a channel page caches its avatar), so a fresh device does not
 * burst dozens of requests at the upstream.
 */
async function fillAvatars(channels: Subscription[]): Promise<void> {
	if (filling) return;
	filling = true;
	try {
		const missing: string[] = [];
		const known: Record<string, string> = {};
		for (const { authorId } of channels) {
			const url = await avatarFromChannelId(authorId);
			if (url) known[authorId] = url;
			else missing.push(authorId);
		}
		channelAvatarUrls.update((urls) => ({ ...urls, ...known }));

		let failures = 0;
		for (const authorId of missing) {
			if (failures >= 3) break;
			try {
				await getChannel(authorId);
				const url = await avatarFromChannelId(authorId);
				if (url) channelAvatarUrls.update((urls) => ({ ...urls, [authorId]: url }));
				failures = 0;
			} catch {
				failures += 1;
			}
			await new Promise((done) => setTimeout(done, 400));
		}
	} finally {
		filling = false;
	}
}

export function loadSubscribedChannels(force = false): Promise<void> {
	if (loading && !force) return loading;
	loading = getSubscriptions()
		.then((channels) => {
			const sorted = [...channels].sort((a, b) =>
				a.author.localeCompare(b.author, undefined, { sensitivity: 'base' })
			);
			subscribedChannels.set(sorted);
			void fillAvatars(sorted);
		})
		.catch(() => subscribedChannels.set([]));
	return loading;
}

export function clearSubscribedChannels(): void {
	loading = undefined;
	subscribedChannels.set([]);
}
