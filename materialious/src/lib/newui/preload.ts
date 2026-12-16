// The new interface loads in layers: the layout imports the shell, the page imports its body once
// the shell is up. Each import waits for the one before it to run, and on a slow link every hop is a
// round trip plus a parse, so the first screen came after four of them. The root layout asks for
// the whole chain at once, as soon as it knows the route; the network is idle between hops, so the
// bytes arrive in the gaps and every later import finds its module already there.
import { get } from 'svelte/store';
import { isYTBackend } from '#lib/backend';
import { invidiousAuthStore } from '#lib/store';
import { newInterfaceActive } from './state';

type Loader = () => Promise<unknown>;

const shell: Loader[] = [() => import('./Shell.svelte'), () => import('./ContentArea.svelte')];

const pages: [RegExp, () => Loader[]][] = [
	[
		/^\/?$/,
		// The ranked feed is only for a signed-in account or a YouTube backend.
		() =>
			isYTBackend() || get(invidiousAuthStore)
				? [() => import('./NewHome.svelte'), () => import('./ShortsShelf.svelte')]
				: []
	],
	[/^\/subscriptions\/?$/, () => [() => import('./NewSubscriptions.svelte')]],
	[/^\/watch\//, () => [() => import('./watch/WatchChrome.svelte')]],
	[/^\/library\/?$/, () => [() => import('./pages/Library.svelte')]],
	[/^\/playlists\/?$/, () => [() => import('./pages/Playlists.svelte')]],
	[/^\/playlist\//, () => [() => import('./pages/Playlist.svelte')]],
	[/^\/settings\/?$/, () => [() => import('./pages/Settings.svelte')]],
	[/^\/history\/?$/, () => [() => import('./pages/History.svelte')]],
	[/^\/channel\//, () => [() => import('./pages/Channel.svelte')]],
	[/^\/search\/?$/, () => [() => import('./pages/SearchHome.svelte')]],
	[/^\/search\//, () => [() => import('./pages/Search.svelte')]]
];

/** Starts every import the new interface's page at `route` (a pathname without the base) will ask for. */
export function preloadNewInterface(route: string): void {
	if (import.meta.env.TIZEN_BUILD || !get(newInterfaceActive)) return;
	for (const load of shell) void load().catch(() => {});
	for (const [pattern, loaders] of pages)
		if (pattern.test(route)) for (const load of loaders()) void load().catch(() => {});
}
