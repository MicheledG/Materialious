import { Capacitor } from '@capacitor/core';
import { backendFetch } from '#lib/api/backend/request';
import { PO_TOKEN_ROUTE } from './poTokenRoute';

/**
 * The backend's PoToken route (`poTokenRoute.ts`), on the backend that served
 * the page or, from a `file://` page, the configured one.
 */
export async function webPoTokenMinter(
	requestKey: string,
	contentBinding: string,
	forceRefresh = false
): Promise<string> {
	// A `file://` page has no cookie for the backend to read, and no origin of its
	// own to put in front of the address: the configured backend's address and
	// the session's bearer token are what `backendFetch` adds.
	const resp = await backendFetch(PO_TOKEN_ROUTE, {
		signal: AbortSignal.timeout(60_000),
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
