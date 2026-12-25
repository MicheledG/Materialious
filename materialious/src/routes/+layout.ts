import { browser } from '$app/env';
import { resolve } from '$app/paths';
import { resolvePath } from '#lib/paths';
import { routePathname } from '#lib/route';
import { redirect } from '@sveltejs/kit';
import { getResolveUrl } from '#lib/api/index';
import { resolvePlatform } from '#lib/platform';
import '#lib/i18n/index.js';
import { initI18n } from '#lib/i18n/index';
import { getPages } from '#lib/navPages';
import {
	invidiousInstanceStore,
	interfaceDefaultPage,
	materialiousBackendStore,
	rawMasterKeyStore,
	filterContentListStore,
	filterContentUrlStore,
	filterContentUrlAutoUpdateStore,
	hydrateSettings
} from '#lib/store';
import { get } from 'svelte/store';
import { isFileOrigin, isYTBackend } from '#lib/backend';
import {
	dropAbandonedSignIn,
	isAddingAccount,
	isSignInPath,
	rememberActiveProfile
} from '#lib/auth';
import { isOwnBackend } from '#lib/shared/index';
import '#lib/fetchProxy.js';
import { installHasMain } from '#lib/tizen/hasMain';
import { tvUiActive, TV_ROUTE } from '#lib/tv/active';
import { bootTarget } from '#lib/tv/nav';
import { loadContentFilterFromURL } from '#lib/filtering/index';
import { configBackend } from '#lib/api/backend/index';
import { configBackendCache } from '#lib/stores/backend';
import { preloadNewInterface } from '#lib/newui/preload';

// The app renders in the browser only, and no page is prerendered: the
// `+layout.server.ts` beside this file says so. Without it SvelteKit loads this
// layout on the server during the build, where the browser code it imports
// cannot run.

// The default page is where opening the app lands: a later visit to Home, in the same page, stays.
let opening = true;

export async function load({ url }) {
	const firstLoad = opening;
	opening = false;

	if (browser) {
		const base = resolve('/(app)');
		const route = routePathname(url);
		preloadNewInterface(route.startsWith(base) ? route.slice(base.length) : route);

		installHasMain();
		await initI18n();
	}

	// Persisted stores hydrate asynchronously on Android. Wait for them before
	// making routing decisions that depend on the saved settings.
	await hydrateSettings();

	await resolvePlatform();

	// The route's pathname, which the hash router of the Tizen build keeps in the
	// hash rather than in the location (src/lib/route.ts).
	const pathname = routePathname(url);

	// The TV's sign-in is not a route: its own screen resumes and cancels it.
	if (browser && firstLoad && isAddingAccount() && !tvUiActive() && !isSignInPath(pathname)) {
		if (dropAbandonedSignIn()) {
			location.reload();
			return {};
		}
	}

	if (get(materialiousBackendStore)) {
		const config = await configBackend();
		if (!config) return;

		configBackendCache.set(config);
	}

	// Record the account this device is signed in to, so the profile list is
	// ready before any switcher exists to fill it. After the server's config:
	// without it a Materialious account would be filed as its Invidious link.
	rememberActiveProfile();

	if (get(filterContentUrlAutoUpdateStore)) {
		const filterUrl = get(filterContentUrlStore);
		if (filterUrl) {
			try {
				loadContentFilterFromURL(filterUrl).then((filterList) =>
					filterContentListStore.set(filterList)
				);
			} catch {
				// Continue regardless of error
			}
		}
	}

	const resolvedRoot = resolve('/(app)');

	// The TV interface decides for itself what to show (sign-in, profiles, home):
	// every address opens its one route, so no routed page loads behind it.
	if (tvUiActive()) {
		const watch = pathname.match(/^\/(?:watch|tv)\/([^/]+)/);
		if (watch) {
			let playlist: string | null = null;
			try {
				playlist = url.searchParams.get('playlist');
			} catch {
				// The hash router's address carries it after the `?`.
			}
			bootTarget.video = { videoId: watch[1], playlistId: playlist };
		}
		if (pathname !== TV_ROUTE) throw redirect(302, resolve('/(no-layout)/tvapp'));
		return {};
	}

	if (pathname.startsWith(resolvedRoot + '@')) {
		const username = pathname.substring(resolvedRoot.length).split('/')[0];

		try {
			const resolvedUrl = await getResolveUrl(`www.youtube.com/${username}`);
			if (resolvedUrl.pageType === 'WEB_PAGE_TYPE_CHANNEL') {
				throw redirect(
					302,
					resolve('/(app)/channel/[slug]', {
						slug: resolvedUrl.ucid
					})
				);
			}
		} catch {
			// ignore errors
		}
	}

	const defaultPage = get(interfaceDefaultPage);

	if (
		firstLoad &&
		defaultPage &&
		defaultPage !== '/' &&
		defaultPage.startsWith('/') &&
		pathname === resolvedRoot &&
		window.history.length < 3
	) {
		for (const page of getPages()) {
			if (page.href === defaultPage) {
				throw redirect(302, resolvePath(defaultPage));
			}
		}
	}

	const isLoginPage =
		isSignInPath(pathname) ||
		// A scanned code lands here signed out: the page decides what to do with it,
		// and a redirect would lose the code.
		pathname.endsWith('/link');
	const isSetupPage = pathname.endsWith('/setup');

	if (!isLoginPage) {
		if (isOwnBackend()?.requireAuth && !get(rawMasterKeyStore)) {
			throw redirect(302, resolve('/(app)/login/internal'));
		}

		// A remote backend never asks for a sign-in on its own (`requireAuth` is
		// not read from it), but the TV app has no way to play without one: its
		// every request goes through that backend's proxy.
		if (isFileOrigin() && get(materialiousBackendStore) && !get(rawMasterKeyStore)) {
			throw redirect(302, resolve('/(app)/login/internal'));
		}

		if (!get(invidiousInstanceStore) && !isYTBackend() && !isSetupPage) {
			throw redirect(302, resolve('/(app)/setup'));
		}
	}

	return {};
}
