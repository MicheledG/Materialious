import type { Feed, Subscription, Video } from '../model';
import { buildAuthHeaders, buildLinkedPath, buildPath, fetchErrorHandle, fetchInvidious } from './request';

export async function getPopularInvidious(fetchOptions?: RequestInit): Promise<Video[]> {
	const resp = await fetchErrorHandle(await fetchInvidious(buildPath('popular'), fetchOptions));
	return await resp.json();
}

export async function getTrendingInvidious(fetchOptions?: RequestInit): Promise<Video[]> {
	const resp = await fetchErrorHandle(await fetchInvidious(buildPath('trending'), fetchOptions));
	return await resp.json();
}

export async function getFeedInvidious(
	maxResults: number,
	page: number,
	fetchOptions: RequestInit = {}
): Promise<Feed> {
	const path = buildLinkedPath('auth/feed');
	path.searchParams.set('max_results', maxResults.toString());
	path.searchParams.set('page', page.toString());
	const resp = await fetchErrorHandle(
		await fetchInvidious(path, { ...buildAuthHeaders(true), ...fetchOptions })
	);
	return await resp.json();
}

export async function getSubscriptionsInvidious(
	fetchOptions: RequestInit = {}
): Promise<Subscription[]> {
	const resp = await fetchErrorHandle(
		await fetchInvidious(buildLinkedPath('auth/subscriptions'), {
			...buildAuthHeaders(true),
			...fetchOptions
		})
	);
	return await resp.json();
}
