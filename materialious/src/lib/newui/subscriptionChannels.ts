// The Channels half of Subscriptions. Pure, so it runs under `node --test`.

import { orderChannels, type ChannelOrderMode } from '../feed/engine/rank';
import type { Profile } from '../feed/engine/profile';
import { channelsWithNewVideos } from './feedFilter';

export interface ChannelLine {
	author: string;
	authorId: string;
}

export type ChannelOrder = ChannelOrderMode;
export const channelOrders: readonly ChannelOrder[] = ['relevant', 'new', 'name'];

/** The channels by name, ignoring case. */
export function sortByName<T extends ChannelLine>(channels: readonly T[]): T[] {
	return [...channels].sort(
		(a, b) =>
			a.author.toLowerCase().localeCompare(b.author.toLowerCase()) ||
			a.authorId.localeCompare(b.authorId)
	);
}

/** The channels whose name holds the query, in the given order; a blank query keeps all. */
export function filterChannels<T extends ChannelLine>(channels: readonly T[], query: string): T[] {
	const q = query.trim().toLowerCase();
	return q ? channels.filter((channel) => channel.author.toLowerCase().includes(q)) : [...channels];
}

/**
 * The channels in the chosen order (docs/subscriptions-order.md). `latest` maps a channel to its
 * newest known upload in seconds; the unseen flag is the one behind the dot in the strip.
 */
export function orderSubscribed<T extends ChannelLine>(
	channels: readonly T[],
	mode: ChannelOrder,
	profile: Profile,
	latest: Readonly<Record<string, number>>,
	seen: Readonly<Record<string, number>>,
	nowMs: number
): T[] {
	const fresh = channelsWithNewVideos(
		Object.entries(latest).map(([authorId, published]) => ({ authorId, published })),
		Math.floor(nowMs / 1000),
		seen
	);
	const byId = new Map(channels.map((channel) => [channel.authorId, channel]));
	const ids = orderChannels(
		channels.map((channel) => ({
			id: channel.authorId,
			name: channel.author,
			latestMs: latest[channel.authorId] === undefined ? null : latest[channel.authorId] * 1000,
			unseen: fresh.has(channel.authorId)
		})),
		profile,
		nowMs,
		mode
	);
	return ids.map((id) => byId.get(id) as T);
}
