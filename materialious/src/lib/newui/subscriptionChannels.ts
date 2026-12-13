// The Channels half of Subscriptions. Pure, so it runs under `node --test`.

export interface ChannelLine {
	author: string;
	authorId: string;
}

export type ChannelOrder = 'name' | 'recent';

/** The channels by name, ignoring case. */
export function sortByName<T extends ChannelLine>(channels: readonly T[]): T[] {
	return [...channels].sort(
		(a, b) =>
			a.author.toLowerCase().localeCompare(b.author.toLowerCase()) ||
			a.authorId.localeCompare(b.authorId)
	);
}

/** Channels most recently heard from first, by the loaded feed; the rest follow by name. */
export function sortByRecent<T extends ChannelLine>(
	channels: readonly T[],
	videos: readonly { authorId?: string; published?: number | string }[]
): T[] {
	const latest = new Map<string, number>();
	for (const video of videos) {
		if (!video.authorId || typeof video.published !== 'number') continue;
		if (video.published > (latest.get(video.authorId) ?? -1))
			latest.set(video.authorId, video.published);
	}
	return [...channels].sort(
		(a, b) =>
			(latest.get(b.authorId) ?? -1) - (latest.get(a.authorId) ?? -1) ||
			a.author.toLowerCase().localeCompare(b.author.toLowerCase())
	);
}

/** The channels whose name holds the query, in the given order; a blank query keeps all. */
export function filterChannels<T extends ChannelLine>(channels: readonly T[], query: string): T[] {
	const q = query.trim().toLowerCase();
	return q ? channels.filter((channel) => channel.author.toLowerCase().includes(q)) : [...channels];
}
