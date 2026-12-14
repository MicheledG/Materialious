import { backendFetch } from './request';

/**
 * A channel's Shorts from this server's own InnerTube route, for when the
 * Invidious in front of it cannot parse the tab. Undefined when the route is
 * missing, refuses, or has nothing.
 */
export async function getChannelShortsFallback(
	channelId: string,
	continuation?: string
): Promise<{ videos: unknown[]; continuation?: string } | undefined> {
	try {
		const query = continuation ? `?continuation=${encodeURIComponent(continuation)}` : '';
		const resp = await backendFetch(`/api/shorts/${encodeURIComponent(channelId)}${query}`);
		if (!resp.ok) return undefined;
		const data = await resp.json();
		return Array.isArray(data?.videos) && data.videos.length ? data : undefined;
	} catch {
		return undefined;
	}
}
