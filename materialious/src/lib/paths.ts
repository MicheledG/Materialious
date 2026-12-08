import { resolve } from '$app/paths';
import { isAndroidTv } from './utils.js';

const resolvePathname = resolve as unknown as (pathname: string) => string;

export function resolvePath(pathname: string): string {
	return resolvePathname(pathname.startsWith('/') ? pathname.slice(1) : pathname);
}

export function resolveWatchPath(videoId: string, playlistId?: string): string {
	const path = isAndroidTv()
		? resolve('/(no-layout)/tv/[slug]', { slug: videoId })
		: resolve('/(app)/watch/[slug]', { slug: videoId });

	return playlistId ? `${path}?playlist=${playlistId}` : path;
}

/**
 * The channel page's address, or none when the channel has no id: a card from
 * a recommendation or a comment may carry an empty one, and `resolve` throws
 * `route_param_missing` for an empty route parameter, which failed the whole
 * page render rather than leaving one link without a target.
 */
export function resolveChannelPath(authorId: string | undefined | null): string | undefined {
	return authorId ? resolve('/(app)/channel/[slug]', { slug: authorId }) : undefined;
}

/**
 * The address a link to a video carries. A page served over HTTP gives the full
 * address; a file page (the TV app) has no origin to put in front, and its route
 * is the hash, so the link is the hash route itself (`#/tv/<id>`), never `file://#/…`.
 */
export function resolveWatchHref(videoId: string, playlistId?: string): string {
	const path = resolveWatchPath(videoId, playlistId || undefined);
	return typeof location !== 'undefined' && location.protocol === 'file:'
		? path
		: `${location.origin}${path}`;
}
