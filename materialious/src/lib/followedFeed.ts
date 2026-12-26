// The cached feed against the account's follows: a channel unfollowed on another device keeps its
// rows in this one's cache.
import { waitAtMost } from './player/latePosition';

/** Past this the feed is not held back. */
const WAIT_MS = 2000;
/** The pages of one screen, and a screen opened after another, go by one answer. */
const KEEP_MS = 60_000;

export function createFollows<T extends { channelId: string }>(
	ask: () => Promise<T[]>,
	now: () => number = Date.now,
	waitMs = WAIT_MS
) {
	let inFlight: Promise<T[]> | undefined;
	let known: { at: number; ids: Set<string> } | undefined;
	// Followed here a moment ago: a list asked for before that does not have them.
	const added = new Map<string, number>();

	/** The account's list; callers that ask while a read is out share it. */
	function read(): Promise<T[]> {
		if (!inFlight) {
			const mine = ask().then((list) => {
				known = { at: now(), ids: new Set(list.map((channel) => channel.channelId)) };
				return list;
			});
			inFlight = mine;
			const clear = () => void (inFlight = undefined);
			mine.then(clear, clear);
		}
		return inFlight;
	}

	/** The videos of followed channels, by the last list known when it cannot be read in time; all without one. */
	async function only<V extends { authorId: string }>(videos: V[]): Promise<V[]> {
		if (!videos.length) return videos;
		if (!known || now() - known.at >= KEEP_MS)
			await waitAtMost(read(), waitMs, Symbol('timed-out'));
		const ids = known?.ids;
		if (!ids) return videos;
		return videos.filter(
			({ authorId }) => ids.has(authorId) || now() - (added.get(authorId) ?? -Infinity) < KEEP_MS
		);
	}

	return {
		read,
		only,
		followed: (channelId: string) => {
			added.set(channelId, now());
			known?.ids.add(channelId);
		},
		unfollowed: (channelId: string) => {
			added.delete(channelId);
			known?.ids.delete(channelId);
		}
	};
}
