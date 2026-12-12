// The Shorts shelf and the pager read the same list: the Shorts of the subscription feed,
// minus what the filters hide, and nothing at all while Hide Shorts is on.
import { derived, get } from 'svelte/store';
import { getFeed } from '#lib/api/index';
import { isItemFiltered } from '#lib/filtering/index';
import {
	feedCacheStore,
	filterContentListStore,
	interfaceHideShorts,
	invidiousAuthStore
} from '#lib/store';
import type { FeedItems } from '#lib/feed';
import { isAndroidTv } from '#lib/utils';
import { shortsOf } from './shelf';

export const shelvedShorts = derived(
	[feedCacheStore, interfaceHideShorts, filterContentListStore],
	([$feed, $hide]) => {
		// The TV has its own Shorts shelf (lib/tv/Home.svelte).
		if ($hide || isAndroidTv()) return [];
		return shortsOf(($feed.subscription ?? []).filter((item) => !isItemFiltered(item)));
	}
);

let requested: Promise<void> | undefined;

/** The feed behind the shelf, for a page that does not load it itself (Home on an Invidious account). */
export function ensureSubscriptionFeed(): Promise<void> {
	if (get(feedCacheStore).subscription?.length || !get(invidiousAuthStore)) return Promise.resolve();
	requested ??= getFeed(100, 1)
		.then((feed) => {
			const videos = [...feed.notifications, ...feed.videos] as FeedItems;
			feedCacheStore.update((cache) => ({
				...cache,
				subscription: cache.subscription?.length ? cache.subscription : (videos as never)
			}));
		})
		.catch(() => undefined)
		.finally(() => (requested = undefined));
	return requested;
}
