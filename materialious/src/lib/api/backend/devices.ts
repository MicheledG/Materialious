import { backendFetch } from './request';

/**
 * Ends every session of this account except the one asking. Other devices are
 * refused on their next request and have to sign in again.
 */
export async function logoutOtherDevices(): Promise<boolean> {
	try {
		const response = await backendFetch('/api/user/session/others', { method: 'DELETE' });
		return response.ok;
	} catch {
		return false;
	}
}
