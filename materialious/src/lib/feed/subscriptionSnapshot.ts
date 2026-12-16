import { readFeedSnapshot, saveFeedSnapshot, type Snapshots } from './feedSnapshot';

// The Subscriptions page keeps its first page of videos in the account's own local database, so
// opening it with no network shows the last feed seen instead of an error.
const ID = 'subscription';
const KEEP = 100;

export async function saveSubscriptionSnapshot<T>(
	table: Snapshots,
	videos: readonly T[],
	now = Date.now()
): Promise<void> {
	await saveFeedSnapshot(table, ID, videos, { keep: KEEP, now });
}

export async function readSubscriptionSnapshot<T>(
	table: Pick<Snapshots, 'get'>
): Promise<T[] | null> {
	return (await readFeedSnapshot<T>(table, ID))?.items ?? null;
}
