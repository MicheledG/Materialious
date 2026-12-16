import type { FeedSnapshot } from '#lib/dexie';

// The Subscriptions page keeps its first page of videos in the account's own local database, so
// opening it with no network shows the last feed seen instead of an error. Per profile because the
// database is.
const ID = 'subscription';
const KEEP = 100;

type Snapshots = {
	put(snapshot: FeedSnapshot): Promise<unknown>;
	get(id: string): Promise<FeedSnapshot | undefined>;
};

export async function saveSubscriptionSnapshot<T>(
	table: Snapshots,
	videos: readonly T[],
	now = Date.now()
): Promise<void> {
	if (videos.length === 0) return;
	try {
		await table.put({ id: ID, savedAt: now, videos: videos.slice(0, KEEP) });
	} catch {
		// Storage full or blocked: the feed itself already loaded.
	}
}

export async function readSubscriptionSnapshot<T>(table: Snapshots): Promise<T[] | null> {
	try {
		const snapshot = await table.get(ID);
		return snapshot && snapshot.videos.length > 0 ? (snapshot.videos as T[]) : null;
	} catch {
		return null;
	}
}
