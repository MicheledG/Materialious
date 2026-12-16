import type { FeedSnapshot } from '#lib/dexie';

// A feed page kept in the account's own local database (`feedSnapshots`, per profile because the
// database is), so a page that loaded once still opens with no network. One row per id.
export type Snapshots = {
	put(snapshot: FeedSnapshot): Promise<unknown>;
	get(id: string): Promise<FeedSnapshot | undefined>;
	delete(id: string): Promise<unknown>;
	toArray(): Promise<FeedSnapshot[]>;
};

/**
 * Saves `items` (at most `keep`) under `id`, with `extra` beside them. An empty list never replaces a
 * saved one. With `prefix` and `limit`, only the `limit` newest rows whose id starts with `prefix`
 * stay.
 */
export async function saveFeedSnapshot<T>(
	table: Snapshots,
	id: string,
	items: readonly T[],
	options: { keep: number; extra?: unknown; prefix?: string; limit?: number; now?: number }
): Promise<void> {
	if (items.length === 0) return;
	try {
		await table.put({
			id,
			savedAt: options.now ?? Date.now(),
			videos: items.slice(0, options.keep),
			...(options.extra === undefined ? {} : { extra: options.extra })
		});
		if (options.prefix !== undefined && options.limit !== undefined) {
			const prefix = options.prefix;
			const rows = (await table.toArray())
				.filter((row) => row.id.startsWith(prefix))
				.sort((a, b) => b.savedAt - a.savedAt);
			await Promise.all(rows.slice(options.limit).map((row) => table.delete(row.id)));
		}
	} catch {
		// Storage full or blocked: the page itself already loaded.
	}
}

export async function readFeedSnapshot<T>(
	table: Pick<Snapshots, 'get'>,
	id: string
): Promise<{ items: T[]; extra: unknown } | null> {
	try {
		const snapshot = await table.get(id);
		return snapshot && snapshot.videos.length > 0
			? { items: snapshot.videos as T[], extra: snapshot.extra }
			: null;
	} catch {
		return null;
	}
}
