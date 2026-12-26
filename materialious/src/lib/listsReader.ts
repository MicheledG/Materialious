// Reading the personal playlists, which another device may change at any time.
import { waitAtMost } from './player/latePosition';

/** Lists already known stand in for a request that hangs, as after a sleep. */
const KNOWN_AFTER_MS = 5000;
const LATE = Symbol('late');

/**
 * A read served from the cache until `expire`. A `fresh` read asks every source again: a save must
 * not check itself against an old answer. A source that does not answer stands with its last
 * lists (one server down must not stop a save to the other), and fails the read without any.
 */
export function createListsReader<T>(deps: {
	cached: () => T[] | null;
	keep: (lists: T[]) => void;
	sources: (options: RequestInit) => Promise<T[]>[];
	/** Moves when the account or its lists are changed from here. */
	version: () => number;
	/** Whose lists they are: a source that is down stands with its last ones only for the same account. */
	account: () => unknown;
	waitMs?: number;
}) {
	let expired = false;
	let inFlight: { version: number; lists: Promise<T[]> } | undefined;
	let last: { account: unknown; lists: T[][] } | undefined;

	function read(options: RequestInit = {}, fresh = false): Promise<T[]> {
		const cached = deps.cached();
		if (cached && !fresh && !expired) return Promise.resolve(cached);
		if (fresh) return ask(options, true);
		const version = deps.version();
		if (inFlight?.version === version) return inFlight.lists;
		const asked = ask(options, false);
		const lists = cached
			? waitAtMost(asked, deps.waitMs ?? KNOWN_AFTER_MS, LATE).then((answer) =>
					typeof answer === 'symbol' ? cached : answer
				)
			: asked;
		const mine = { version, lists };
		inFlight = mine;
		const done = () => {
			if (inFlight === mine) inFlight = undefined;
		};
		lists.then(done, done);
		return lists;
	}

	async function ask(options: RequestInit, fresh: boolean, retries = 2): Promise<T[]> {
		const cached = deps.cached();
		const version = deps.version();
		const requests = deps.sources(options);
		const results = await Promise.allSettled(requests);
		if (version !== deps.version()) {
			// The account changed while the request was out, so its answer belongs to
			// the previous one: ask again for the current account instead of failing
			// every caller that was waiting.
			if (retries > 0) return ask(options, fresh, retries - 1);
			throw new Error('Playlist account changed');
		}
		const successful = results.filter((result) => result.status === 'fulfilled');
		const failed = results.find((result) => result.status === 'rejected');
		const known = last && last.account === deps.account() ? last.lists : [];
		if (failed && !successful.length) {
			// Offline after an absence: what was read before is still worth showing.
			if (cached && !fresh) return cached;
			throw failed.reason;
		}
		if (failed && fresh && results.some((r, i) => r.status === 'rejected' && !known[i]))
			throw failed.reason;
		const bySource = results.map((r, i) => (r.status === 'fulfilled' ? r.value : (known[i] ?? [])));
		if (!failed) {
			expired = false;
			last = { account: deps.account(), lists: bySource };
		}
		const lists = bySource.flat();
		deps.keep(lists);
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
