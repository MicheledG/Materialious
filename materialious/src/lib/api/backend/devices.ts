import { backendFetch } from './request';

/**
 * Ends every session of this account except the one asking. Other devices are
 * refused on their next request and have to sign in again. Resolves to how many
 * sessions ended, or null when the request failed.
 */
export async function logoutOtherDevices(): Promise<number | null> {
	try {
		const response = await backendFetch('/api/user/session/others', { method: 'DELETE' });
		if (!response.ok) return null;
		const body = (await response.json().catch(() => null)) as { sessions?: unknown } | null;
		return typeof body?.sessions === 'number' ? body.sessions : 0;
	} catch {
		return null;
	}
}

/** Toast or line shown once the request answered: the count when known, a plain failure otherwise. */
export function logoutOthersMessage(
	ended: number | null
): [key: string, values?: { count: number }] {
	if (ended === null) return ['layout.logoutOthersFailed'];
	if (ended === 0) return ['layout.logoutOthersNone'];
	if (ended === 1) return ['layout.logoutOthersDone'];
	return ['layout.logoutOthersDoneMany', { count: ended }];
}
