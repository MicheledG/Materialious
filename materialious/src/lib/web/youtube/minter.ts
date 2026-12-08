import { Capacitor } from '@capacitor/core';
import { getMaterialiousAuthHeaders, isFileOrigin } from '#lib/backend';

/**
 * The backend's PoToken route: the one that mints tokens in a clean
 * server-side environment. A backend-served page reaches it on this origin
 * with its session cookie; the TV app's `file://` page reaches it
 * cross-origin with the session's bearer token (the backend answers that
 * origin for this route only, src/lib/server/corsPolicy.ts).
 *
 * The address is relative on a page with an origin, so it is always the
 * backend that served the page; a `file://` page's relative address is the
 * widget's own, so there it is the configured backend's.
 */
export async function webPoTokenMinter(
	requestKey: string,
	contentBinding: string,
	forceRefresh = false
): Promise<string> {
	const resp = await fetch('/api/poToken/', {
		signal: AbortSignal.timeout(60_000),
		// A `file://` page has no cookie for the backend to read, and no origin
		// of its own to send one from.
		headers: isFileOrigin() ? { ...getMaterialiousAuthHeaders() } : undefined,
		body: JSON.stringify({
			requestKey,
			contextData: contentBinding,
			forceRefresh
		}),
		method: 'POST'
	});

	if (!resp.ok) {
		let errorMsg = 'An error occurred';
		try {
			errorMsg = (await resp.json()).message;
		} catch {
			// Ignore error
		}

		throw new Error(errorMsg);
	}

	const token = await resp.text();
	if (!token) throw new Error('Server returned an empty playback token');
	return token;
}

/** Whether this platform mints its playback token in a page this side serves. */
export function isWebMinterPlatform(): boolean {
	return Capacitor.getPlatform() === 'web';
}
