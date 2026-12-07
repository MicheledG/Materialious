import { buildAuthHeaders, buildPath, fetchErrorHandle, fetchInvidious } from './request';

export async function notificationsMarkAsReadInvidious(fetchOptions: RequestInit = {}) {
	const path = buildPath('auth/notifications');
	await fetchErrorHandle(await fetchInvidious(path, { ...buildAuthHeaders(), ...fetchOptions }));
}
