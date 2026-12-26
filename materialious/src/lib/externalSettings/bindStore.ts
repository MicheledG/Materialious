import { get, type Writable } from 'svelte/store';

/** What a persisted setting needs from the account: read the stored value, write one. */
export type StoreBackend<T> = {
	read: () => Promise<unknown | null>;
	parse: (raw: unknown) => T | undefined;
	write: (text: string) => Promise<unknown>;
	serialize: (value: T) => string;
	/** False while syncing is switched off or the account has no key. */
	enabled: () => boolean;
};

/**
 * Keeps one setting in step with the account.
 *
 * The stored value is read first and applied to the store; only a change made after that, by the
 * user, is written back. Applying the stored value must not write it: an object setting is a new
 * object each time, so a store would announce it as a change and a fresh device would answer its
 * own sign-in with a write of every object setting. A value equal to the last one read or written
 * is not written either.
 *
 * Resolves to the read, to be run again when another device may have changed the value.
 */
export function bindStoreToBackend<T>(
	store: Writable<T>,
	backend: StoreBackend<T>
): Promise<() => Promise<void>> {
	let applyingRemote = false;
	let initialLoad = true;
	let lastSeen: string | undefined;
	let changes = 0;
	let sending = 0;
	// The latest change did not reach the account: what is stored there is older than this device's.
	let unsent = false;

	store.subscribe((value) => {
		if (initialLoad) {
			initialLoad = false;
			return;
		}
		if (applyingRemote || !backend.enabled() || value === undefined) return;
		const text = backend.serialize(value);
		if (text === lastSeen) return;
		lastSeen = text;
		const change = ++changes;
		sending++;
		const sent = (failed: boolean) => {
			sending--;
			if (change === changes) unsent = failed;
		};
		void backend.write(text).then(
			() => sent(false),
			// Remote instance unreachable while syncing.
			() => sent(true)
		);
	});

	const read = () => {
		const before = changes;
		return backend
			.read()
			.then((stored) => {
				if (stored === null || !backend.enabled()) return;
				// A change made here meanwhile, or still on its way, is newer than the answer.
				if (changes !== before || sending > 0 || unsent) return;
				const parsed = backend.parse(stored);
				if (parsed === null || parsed === undefined) return;
				const text = backend.serialize(parsed);
				if (text === lastSeen) return;
				lastSeen = text;
				const current = get(store);
				if (current !== undefined && backend.serialize(current) === text) return;
				applyingRemote = true;
				try {
					store.set(parsed);
				} finally {
					applyingRemote = false;
				}
			})
			.catch(() => {
				// Remote instance unreachable, keep the local value.
			});
	};

	return read().then(() => read);
}
