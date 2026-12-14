// The Shorts shelf and the pager read the same list: the Shorts of the subscription feed,
// minus what the filters hide, and nothing at all while Hide Shorts is on.
import { derived, get, writable } from 'svelte/store';
import { getChannelContent, getFeed, getSubscriptions } from '#lib/api/index';
import { isItemFiltered } from '#lib/filtering/index';
import {
	feedCacheStore,
	filterContentListStore,
	interfaceHideShorts,
	invidiousAuthStore
} from '#lib/store';
import type { FeedItems } from '#lib/feed';
import { isAndroidTv } from '#lib/utils';
import { interleave, mergeShorts, shortsOf } from './shelf';

const feedShorts = derived([feedCacheStore, filterContentListStore], ([$feed]) =>
	// The TV has its own Shorts shelf (lib/tv/Home.svelte).
	isAndroidTv() ? [] : shortsOf(($feed.subscription ?? []).filter((item) => !isItemFiltered(item)))
);

export const shelvedShorts = derived([feedShorts, interfaceHideShorts], ([$shorts, $hide]) =>
	$hide ? [] : $shorts
);

// Clips fetched straight from the subscribed channels, for the Shorts page when the feed holds few.
const channelShorts = writable<object[]>([]);

/** What the Shorts page pages through, whatever Hide Shorts says: the feed's clips, then the subscribed channels' own Shorts. */
export const pagerShorts = derived([feedShorts, channelShorts], ([$shelf, $extra]) =>
	mergeShorts($shelf, $extra)
);

let channelsRequested = false;

/** The Shorts of the first few subscribed channels (this server's InnerTube route backs the tab). */
export async function ensureChannelShorts(): Promise<void> {
	// The setting hides Shorts from the feeds; the Shorts page itself still plays them.
	if (channelsRequested || !get(invidiousAuthStore)) return;
	if (get(feedShorts).length >= 10) return;
	channelsRequested = true;
	try {
		const channels = (await getSubscriptions()).slice(0, 8);
		const lists = await Promise.all(
			channels.map((channel) =>
				getChannelContent(channel.authorId, { type: 'shorts' })
					.then((content) => (content as { videos?: object[] }).videos ?? [])
					.catch(() => [] as object[])
			)
		);
		channelShorts.set(interleave(lists, 40).filter((item) => !isItemFiltered(item as never)));
	} catch {
		channelsRequested = false;
	}
}

let requested: Promise<void> | undefined;

/** The feed behind the shelf, for a page that does not load it itself (Home on an Invidious account). */
export function ensureSubscriptionFeed(): Promise<void> {
	if (get(feedCacheStore).subscription?.length || !get(invidiousAuthStore))
		return Promise.resolve();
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
