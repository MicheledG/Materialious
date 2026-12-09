// Which minter a web page tries, and in which order. Pure, so it is unit
// tested with `node --test` (test/mint-selection.test.ts).
//
// The backend's JSDOM mint comes first, the page's own BotGuard VM is the
// fallback when the backend cannot mint (and a pinned choice for measuring):
// measured against the live instance (docs/FORK.md, "Playback token"), a
// token the browser's VM minted was left pending (stream protection status 2)
// in every session where the backend's token was accepted (status 1). A
// platform that cannot run BotGuard in the page (an old TV engine) only has
// the backend.

export type MinterKind = 'browser' | 'server';

/** Set in `localStorage` under `poTokenMinter` to pin one minter. */
export type MinterPreference = 'auto' | 'browser' | 'server';

export function parseMinterPreference(value: string | null | undefined): MinterPreference {
	return value === 'browser' || value === 'server' ? value : 'auto';
}

export function mintOrder(options: {
	preference: MinterPreference;
	browserSupported: boolean;
}): MinterKind[] {
	if (options.preference === 'server') return ['server'];
	if (!options.browserSupported) return ['server'];
	if (options.preference === 'browser') return ['browser'];
	return ['server', 'browser'];
}

/**
 * Runs the minters in order and returns the first token. The error of the
 * last one is thrown when none produces a token.
 */
export async function mintWithFallback(
	order: MinterKind[],
	minters: Record<MinterKind, () => Promise<string>>,
	onFailure?: (kind: MinterKind, error: unknown) => void
): Promise<{ token: string; kind: MinterKind }> {
	let lastError: unknown = new Error('No playback token minter is available');
	for (const kind of order) {
		try {
			const token = await minters[kind]();
			if (token) return { token, kind };
			lastError = new Error(`The ${kind} minter returned an empty token`);
		} catch (error) {
			lastError = error;
		}
		onFailure?.(kind, lastError);
	}
	throw lastError;
}
