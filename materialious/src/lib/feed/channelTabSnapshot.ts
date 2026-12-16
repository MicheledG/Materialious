import { readFeedSnapshot, saveFeedSnapshot, type Snapshots } from './feedSnapshot';

// A channel's Shorts, Live and Playlists tabs: the first page of each, kept per channel and tab
// (the twenty last opened channels at three tabs each), so a tab that was open once still opens
// with no network. The Videos tab and the header have their own snapshot (channelSnapshot.ts).
const PREFIX = 'channel-tab:';
const KEEP = 60;
const TABS = 60;

export type ChannelTabKind = 'videos' | 'playlists';
type TabContent<V, P> = { videos: V[] } | { playlists: P[] };

export async function saveChannelTabSnapshot<V, P>(
	table: Snapshots,
	slug: string,
	tab: string,
	content: { videos: readonly V[] } | { playlists: readonly P[] },
	now = Date.now()
): Promise<void> {
	const kind: ChannelTabKind = 'videos' in content ? 'videos' : 'playlists';
	await saveFeedSnapshot(
		table,
		`${PREFIX}${slug}:${tab}`,
		'videos' in content ? content.videos : content.playlists,
		{ keep: KEEP, extra: kind, prefix: PREFIX, limit: TABS, now }
	);
}

export async function readChannelTabSnapshot<V, P>(
	table: Pick<Snapshots, 'get'>,
	slug: string,
	tab: string
): Promise<TabContent<V, P> | null> {
	const saved = await readFeedSnapshot<V & P>(table, `${PREFIX}${slug}:${tab}`);
	if (!saved) return null;
	return saved.extra === 'playlists'
		? { playlists: saved.items as P[] }
		: { videos: saved.items as V[] };
}
