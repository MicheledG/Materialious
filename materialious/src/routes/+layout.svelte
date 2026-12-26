<script lang="ts">
	import { cancelAddingAccount, isAddingAccount, isSignInPath } from '#lib/auth';
	import {
		darkModeStore,
		interfaceAdvancedThemingStore,
		interfaceAmoledTheme,
		interfaceBorderRadiusStore,
		invidiousAuthStore,
		materialiousBackendStore,
		rawMasterKeyStore,
		themeColorStore
	} from '#lib/store';
	import { isAndroidTv } from '#lib/utils';
	import { exitTizenApp, isTizenBackKey, registerTizenKeys } from '#lib/tizen/keys';
	import { isTizenTv } from '#lib/platform';
	import { installTizenSpatialNavigation } from '#lib/tizen/spatial';
	import { tvUiActive, TV_ROUTE } from '#lib/tv/active';
	import { newInterfaceActive } from '#lib/newui/state';
	import { openAddress } from '#lib/tv/nav';
	import { routePathname } from '#lib/route';
	import ui from 'beercss';
	import { closeTopmostDialog } from '#lib/android/backButton';
	import { App } from '@capacitor/app';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { get } from 'svelte/store';
	import { resolve } from '$app/paths';
	import '#lib/css/global.css';
	import 'beercss';

	import {
		clearThemeColors,
		loadDynamicColors,
		setAmoledTheme,
		setStatusBarColor,
		setTheme,
		setThemeColors
	} from '#lib/theme/index';

	import { pwaInfo } from 'virtual:pwa-info';
	import { onMount } from 'svelte';
	import { registerOffline, watchConnectivity } from '#lib/offline';
	import { syncViewportOnRotation } from '#lib/viewportSync';
	import { startDiagFromQuery } from '#lib/diag/collect';
	import { Capacitor } from '@capacitor/core';
	import colorTheme, { convertToHexColorCode } from '#lib/android/plugins/colorTheme';
	import { Browser } from '@capacitor/browser';
	import {
		bookmarkletLoadFromUrl,
		loadSettingsFromEnv,
		refreshSyncedSettings,
		syncSettingsToBackend
	} from '#lib/externalSettings/index';
	import { configBackend } from '#lib/api/backend/index';
	import { configBackendCache } from '#lib/stores/backend';
	import { isOwnBackend } from '#lib/shared/index';
	import { expirePersonalPlaylists } from '#lib/api/index';
	import { reloadLikedIds } from '#lib/liked';
	import { onReturnAfterAway } from '#lib/returnAfterAway';
	import Update from '#lib/components/settings/Update.svelte';
	import { isDesktopUpdateBuild, isTvUpdateBuild } from '#lib/updater';
	import BrowserCompanionRequired from '#lib/components/access/BrowserCompanionRequired.svelte';

	let { children } = $props();

	// On a Samsung TV the routed pages are replaced by the TV interface, which
	// keeps its own stack of screens. What still navigates by address (the player,
	// the shared components) lands on a screen of it.
	const tvUi = tvUiActive();
	beforeNavigate((navigation) => {
		if (!tvUi || navigation.willUnload || !navigation.to) return;
		const pathname = routePathname(navigation.to.url);
		if (pathname === TV_ROUTE) return;
		navigation.cancel();
		let search = navigation.to.url.searchParams;
		const hash = navigation.to.url.hash;
		if (hash.includes('?')) search = new URLSearchParams(hash.slice(hash.indexOf('?') + 1));
		openAddress(pathname, search);
	});

	materialiousBackendStore.subscribe(async () => {
		let config;
		try {
			config = await configBackend();
		} catch {
			config = null;
		}
		if (!config) return;

		configBackendCache.set(config);
	});

	themeColorStore.subscribe(async (hex) => {
		if (!hex || Object.keys($interfaceAdvancedThemingStore).length > 0) return;
		await loadDynamicColors();
		await ui('theme', hex);
	});

	interfaceAdvancedThemingStore.subscribe(async (colors) => {
		if (Object.keys(colors).length === 0) {
			clearThemeColors();
		} else {
			setThemeColors(colors);
		}
		await setStatusBarColor();
	});

	interfaceBorderRadiusStore.subscribe((radius) => {
		document.documentElement.style.setProperty('--border-radius', `${radius}rem`);
	});

	interfaceAmoledTheme.subscribe(async () => {
		if (Object.keys($interfaceAdvancedThemingStore).length > 0) return;

		setAmoledTheme();
		await setStatusBarColor();
	});

	darkModeStore.subscribe(async () => {
		if (Object.keys($interfaceAdvancedThemingStore).length > 0) return;

		setTheme();
		setAmoledTheme();

		await setStatusBarColor();
	});

	async function goBack(canGoBack: boolean) {
		// Pages can preventDefault() this to handle back themselves (e.g. close an overlay).
		if (!window.dispatchEvent(new Event('materialious:back', { cancelable: true }))) return;

		// An open dialog (settings, queue) closes first, as it does for the user's thumb.
		if (closeTopmostDialog(document, (selector) => ui(selector))) return;

		if (canGoBack) {
			window.history.back();
		} else if (isTizenTv()) {
			exitTizenApp();
		} else {
			await App.exitApp();
		}
	}

	App.addListener('backButton', (data) => goBack(data.canGoBack));

	App.addListener('appUrlOpen', (data) => {
		const url = new URL(data.url);

		// Handle youtube deeplinks
		if (url.protocol !== 'materialious-auth:') {
			let videoId = url.searchParams.get('v');
			if (!videoId) {
				videoId = url.pathname.split('/')[1];
			}

			if (videoId === 'shorts') {
				videoId = url.pathname.split('/')[2];
			}

			if (!videoId) {
				return;
			}

			goto(resolve('/(app)/watch/[slug]', { slug: videoId }));
		} else {
			// Auth response handling for Mobile
			const username = url.searchParams.get('username');
			const token = url.searchParams.get('token');

			if (username && token) {
				invidiousAuthStore.set({
					username: username,
					token: token
				});

				goto(resolve('/(app)'));
			}
		}
	});

	// The document's own first screen (src/app.html) goes when a screen of the app replaces it
	// ((app)/+layout.svelte); this is for the pages outside that layout, and for a failure.
	onMount(() => {
		const timer = setTimeout(() => document.getElementById('boot-splash')?.remove(), 3000);
		return () => clearTimeout(timer);
	});
	onMount(() =>
		onReturnAfterAway(() => {
			expirePersonalPlaylists();
			reloadLikedIds();
			refreshSyncedSettings();
		})
	);
	onMount(() => syncViewportOnRotation());
	onMount(() => startDiagFromQuery());
	onMount(() => {
		registerOffline();
		return watchConnectivity();
	});

	onMount(async () => {
		await ui();

		if (isTizenTv() && !tvUi) {
			installTizenSpatialNavigation();
			registerTizenKeys();
			// The remote's Back key is a key event, not the Android back button.
			window.addEventListener('keydown', (event) => {
				if (!isTizenBackKey(event)) return;
				event.preventDefault();
				void goBack(window.history.length > 1);
			});
		}

		if (Capacitor.getPlatform() === 'android') {
			if (!$themeColorStore) {
				try {
					const colorPalette = await colorTheme.getColorPalette();
					const colorAsHex = convertToHexColorCode(colorPalette.primary);
					themeColorStore.set(colorAsHex);
					await loadDynamicColors();
					await ui('theme', colorAsHex);
				} catch {
					// Continue regardless of error
				}
			}

			document.addEventListener('click', async (event: MouseEvent) => {
				// Handles opening links in browser for android.
				const link = (event.target as HTMLElement).closest('a');

				if (link && link.href && link.href.startsWith('http') && link.target === '_blank') {
					event.preventDefault();
					await Browser.open({ url: link.href });
				}
			});
		}

		await loadSettingsFromEnv();
		// Should always be loaded after env settings
		// So user preferences overwrite instance preferences.
		bookmarkletLoadFromUrl();

		setThemeColors($interfaceAdvancedThemingStore);
	});

	let syncToSettingsInitialized = false;
	function startSettingsSync() {
		// A key entered by an account being added: this page's settings are the previous one's.
		if (get(rawMasterKeyStore) === undefined || syncToSettingsInitialized || isAddingAccount()) {
			return;
		}
		syncToSettingsInitialized = true;
		syncSettingsToBackend();
	}
	rawMasterKeyStore.subscribe(startSettingsSync);

	// Not in a `load()`: hovering a link runs those.
	afterNavigate(({ to }) => {
		// The sign-in page of "Add account" left inside the app ends it, as opening the app on
		// another page does (`+layout.ts`). The TV's sign-in is not a route.
		if (!tvUi && to && isAddingAccount() && !isSignInPath(routePathname(to.url))) {
			cancelAddingAccount();
			location.reload();
			return;
		}
		// Skipped while the account was being added, which may have ended without a new page.
		startSettingsSync();
	});

	let webManifestLink = $derived(pwaInfo ? pwaInfo.webManifest.linkTag : '');
	let browserCompanionRequired = $derived(
		isOwnBackend()?.requireCompanion === true &&
			Capacitor.getPlatform() === 'web' &&
			typeof window !== 'undefined' &&
			!window.materialiousCompanionFetch
	);
</script>

<svelte:head>
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html webManifestLink}

	{#if isTizenTv()}
		<style>
			/* A TV can crop the outer 5% of the picture and is read from 3 m away. */
			html {
				font-size: 20px;
			}

			nav.left {
				padding: 27px 24px 27px 48px;
			}

			main.root {
				padding: 27px 48px 27px 8px;
			}
		</style>
	{/if}

	{#if isAndroidTv()}
		<style>
			:not(.item-select):focus {
				outline: 3px solid var(--primary);
				outline-offset: 2px;
				box-shadow: none;
			}

			body:focus,
			#main-content:focus,
			[tabindex='-1']:focus,
			.item-select:focus {
				outline: none;
				box-shadow: none;
			}
		</style>
	{:else if $newInterfaceActive}
		<style>
			/* The components draw their own focus ring, for the keyboard only. */
			:focus:not(:focus-visible),
			#main-content:focus,
			[tabindex='-1']:focus {
				outline: none;
			}
		</style>
	{:else}
		<style>
			:focus {
				outline: none !important;
				box-shadow: none !important;
			}
		</style>
	{/if}
</svelte:head>

{#if tvUi}
	<!-- The TV interface carries the player and YouTube.js: a browser never loads them. -->
	{#await import('#lib/tv/TvApp.svelte') then { default: TvApp }}
		<TvApp />
	{/await}
{:else if browserCompanionRequired}
	<BrowserCompanionRequired />
{:else}
	{@render children?.()}
{/if}

{#if isTvUpdateBuild() || isDesktopUpdateBuild()}
	<Update promptMode />
{/if}
