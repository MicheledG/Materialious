// Reading the personal playlists, which another device may change at any time.

/**
 * A read served from the cache until `expire`. A `fresh` read asks every source again and fails
 * when one does: what a save checks must not be a partial or an old answer.
 */
export function createListsReader<T>(deps: {
	cached: () => T[] | null;
	keep: (lists: T[]) => void;
	sources: (options: RequestInit) => Promise<T[]>[];
	/** Moves when the account or its lists are changed from here. */
	version: () => number;
}) {
	let expired = false;

	async function read(options: RequestInit = {}, fresh = false, retries = 2): Promise<T[]> {
		const cached = deps.cached();
		if (cached && !fresh && !expired) return cached;

		const version = deps.version();
		const requests = deps.sources(options);
		const results = await Promise.allSettled(requests);
		if (version !== deps.version()) {
			// The account changed while the request was out, so its answer belongs to
			// the previous one: ask again for the current account instead of failing
			// every caller that was waiting.
			if (retries > 0) return read(options, fresh, retries - 1);
			throw new Error('Playlist account changed');
		}
		const successful = results.filter((result) => result.status === 'fulfilled');
		const failed = results.find((result) => result.status === 'rejected');
		if (failed && (fresh || !successful.length)) {
			// Offline after an absence: what was read before is still worth showing.
			if (cached && !fresh) return cached;
			throw failed.reason;
		}
		const lists = successful.flatMap((result) => result.value);
		deps.keep(lists);
		expired = false;
		return lists;
	}

	return {
		read,
		expire: () => void (expired = true),
		expired: () => expired
	};
}

/** Brings one list in line with what was asked for, going by its entries as they are now. */
export async function setMembership<E>(
	wanted: boolean,
	entries: E[],
	add: () => Promise<unknown>,
	remove: (entry: E) => Promise<unknown>
): Promise<void> {
	if (!wanted) for (const entry of entries) await remove(entry);
	else if (!entries.length) await add();
}
