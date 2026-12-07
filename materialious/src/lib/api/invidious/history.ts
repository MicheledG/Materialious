import { buildAuthHeaders, buildPath, fetchErrorHandle, fetchInvidious } from './request';

export async function postHistoryInvidious(videoId: string, fetchOptions: RequestInit = {}) {
	await fetchErrorHandle(
		await fetchInvidious(buildPath(`auth/history/${videoId}`), {
			method: 'POST',
			...buildAuthHeaders(),
			...fetchOptions
		})
	);
}
