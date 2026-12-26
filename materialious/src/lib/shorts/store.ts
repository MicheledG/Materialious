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
import type { ChannelContent, ChannelSortBy } from '#lib/api/model';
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

let channelsRead: Promise<void> | undefined;

/**
 * The Shorts of the first few subscribed channels (this server's InnerTube route backs the tab).
 * Rejects when nothing could be read; the next call asks again.
 */
export function ensureChannelShorts(): Promise<void> {
	// The setting hides Shorts from the feeds; the Shorts page itself still plays them.
	if (get(feedShorts).length >= 10) return Promise.resolve();
	channelsRead ??= readSubscribedShorts().catch((error) => {
		channelsRead = undefined;
		throw error;
	});
	return channelsRead;
}

async function readSubscribedShorts(): Promise<void> {
	const channels = (await getSubscriptions()).slice(0, 8);
	const reads = await Promise.allSettled(
		channels.map((channel) => getChannelContent(channel.authorId, { type: 'shorts' }))
	);
	const lists = reads.flatMap((read) =>
		read.status === 'fulfilled' ? [(read.value as { videos?: object[] }).videos ?? []] : []
	);
	if (channels.length > 0 && lists.length === 0) throw new Error('No channel could be read');
	channelShorts.set(interleave(lists, 40).filter((item) => !isItemFiltered(item as never)));
}

/** A channel's Shorts, as its page showed them when one of them was opened. */
export type ChannelShorts = {
	channelId: string;
	sortBy: ChannelSortBy;
	content: Extract<ChannelContent, { videos: unknown }>;
};

/** What the channel page leaves for the pager; a pager opened from a link reads the channel itself. */
export const openedChannel = writable<ChannelShorts | undefined>();

export function channelLeft(channelId: string): ChannelShorts | undefined {
	const opened = get(openedChannel);
	return opened?.channelId === channelId ? opened : undefined;
}

export async function readChannelShorts(channelId: string): Promise<ChannelShorts> {
	const content = await getChannelContent(channelId, { type: 'shorts' });
	return {
		channelId,
		sortBy: 'newest',
		content: 'videos' in content ? content : { videos: [] }
	};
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
