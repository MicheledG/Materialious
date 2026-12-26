import { resolve } from '$app/paths';
import { extractYouTubeUrl, parseYouTubeTarget, targetPath } from '#lib/shareTarget';
import { interfaceHideShorts } from '#lib/store';
import { redirect } from '@sveltejs/kit';
import { get } from 'svelte/store';

// Entry of the PWA Web Share Target (title, text, url) and of `?yt=<link>`:
// finds the YouTube link, opens its page here, otherwise lands on the home page.
export function load({ url }) {
	const raw = extractYouTubeUrl(
		url.searchParams.get('yt'),
		url.searchParams.get('url'),
		url.searchParams.get('text'),
		url.searchParams.get('title')
	);
	const target = raw ? parseYouTubeTarget(raw) : null;

	throw redirect(
		302,
		target
			? targetPath(target, {
					watch: (slug) => resolve('/(app)/watch/[slug]', { slug }),
					short: get(interfaceHideShorts)
						? undefined
						: (id) => `${resolve('/(app)/shorts')}?v=${encodeURIComponent(id)}`,
					playlist: (slug) => resolve('/(app)/playlist/[slug]', { slug }),
					channel: (slug) => resolve('/(app)/channel/[slug]', { slug })
				})
			: resolve('/(app)')
	);
}
