import { readFeedSnapshot, saveFeedSnapshot, type Snapshots } from './feedSnapshot';

// A channel's Videos tab: the first page of its uploads and its header, kept per channel (the
// twenty last opened), so a channel that was open once still opens with no network.
const PREFIX = 'channel:';
const KEEP = 60;
const CHANNELS = 20;

export async function saveChannelSnapshot<V, C>(
	table: Snapshots,
	slug: string,
	channel: C,
	videos: readonly V[],
	now = Date.now()
): Promise<void> {
	await saveFeedSnapshot(table, `${PREFIX}${slug}`, videos, {
		keep: KEEP,
		extra: channel,
		prefix: PREFIX,
		limit: CHANNELS,
		now
	});
}

export async function readChannelSnapshot<V, C>(
	table: Pick<Snapshots, 'get'>,
	slug: string
): Promise<{ channel: C; videos: V[] } | null> {
	const saved = await readFeedSnapshot<V>(table, `${PREFIX}${slug}`);
	return saved && saved.extra ? { channel: saved.extra as C, videos: saved.items } : null;
}
