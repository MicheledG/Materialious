// The cached feed against the account's follows: a channel unfollowed on another device keeps its
// rows in this one's cache.
import { waitAtMost } from './player/latePosition';

/** Past this the feed is not held back. */
const FOLLOWS_WAIT_MS = 2000;

/** Callers that ask while a read is out share it. */
export function shareInFlight<T>(read: () => Promise<T>): () => Promise<T> {
	let inFlight: Promise<T> | undefined;
	return () => {
		if (!inFlight) {
			inFlight = read();
			const clear = () => void (inFlight = undefined);
			inFlight.then(clear, clear);
		}
		return inFlight;
	};
}

/** The videos of followed channels; all of them when the follows cannot be read in time. */
export async function followedOnly<T extends { authorId: string }>(
	videos: T[],
	follows: Promise<{ channelId: string }[]>,
	waitMs = FOLLOWS_WAIT_MS
): Promise<T[]> {
	const answer = await waitAtMost(follows, waitMs, Symbol('timed-out'));
	if (typeof answer === 'symbol') return videos;
	const ids = new Set(answer.map((channel) => channel.channelId));
	return videos.filter((video) => ids.has(video.authorId));
}
