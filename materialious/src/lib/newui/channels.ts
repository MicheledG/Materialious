import { writable } from 'svelte/store';
import { getSubscriptions } from '#lib/api/index';
import type { Subscription } from '#lib/api/model';

/** The channels the signed-in account follows: the strip on phones, the rail on desktop. */
export const subscribedChannels = writable<Subscription[]>([]);

let loading: Promise<void> | undefined;

export function loadSubscribedChannels(force = false): Promise<void> {
	if (loading && !force) return loading;
	loading = getSubscriptions()
		.then((channels) => {
			subscribedChannels.set(
				[...channels].sort((a, b) =>
					a.author.localeCompare(b.author, undefined, { sensitivity: 'base' })
				)
			);
		})
		.catch(() => subscribedChannels.set([]));
	return loading;
}

export function clearSubscribedChannels(): void {
	loading = undefined;
	subscribedChannels.set([]);
}
