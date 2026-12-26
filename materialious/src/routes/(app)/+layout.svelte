<script lang="ts">
	import { startupMarkOnce } from '#lib/startupTiming';
	import { invalidatePersonalPlaylists } from '#lib/api/index';
	import { resolve } from '$app/paths';
	import { resolvePath, resolveWatchPath } from '#lib/paths';
	import { goto } from '$app/navigation';
	import { miniDrag } from '#lib/newui/miniDrag';
	import type { MiniDragMode } from '#lib/newui/miniDragLogic';

	import { navigating, page } from '$app/state';
	import { getFeed, notificationsMarkAsRead } from '#lib/api/index';
	import type { Notification } from '#lib/api/model';
	import Logo from '#lib/components/Logo.svelte';
	import PageLoading from '#lib/components/PageLoading.svelte';
	import Search from '#lib/components/Search.svelte';
	import Thumbnail from '#lib/components/thumbnail/VideoThumbnail.svelte';
	import { AndroidPictureInPicture } from '#lib/android/plugins/androidPictureInPicture';
	import { getPages } from '#lib/navPages';
	import {
		invidiousAuthStore,
		invidiousInstanceStore,
		interfaceDefaultPage,
		interfaceCustomTitleBar,
		playerLoadingStore,
		playerMiniplayerEnabled,
		playerState,
		playerTheatreModeIsActive,
		playerIsInWindowFullscreen,
		materialiousBackendStore,
		rawMasterKeyStore,
		backendInUseStore,
		hideSearchStore,
		keybindStore,
		interfaceMobileBackButtonStore,
		videoQueueStore,
		notificationsClearedAtStore
	} from '#lib/store';
	import { Capacitor } from '@capacitor/core';
	import ui from 'beercss';
	import { onDestroy, onMount } from 'svelte';
	import { derived } from 'svelte/store';
	import { OVERLAYS } from '#lib/newui/overlays';
	import Mousetrap from 'mousetrap';
	import { _ } from '#lib/i18n/index';
	import { refreshSyncedSettings } from '#lib/externalSettings/index';
	import { isMaterialiousAccountActive, isYTBackend } from '#lib/backend';
	import { isAndroidTv, isMobile, keyCodeMap } from '#lib/utils';
	import { getNextFocus } from '@bbc/tv-lrud-spatial';
	import { materialiousLogout } from '#lib/auth';
	import { backendFetch } from '#lib/api/backend/request';
	import PlayerPip from '#lib/components/player/PlayerPip.svelte';
	import Toast, { addToast } from '#lib/components/Toast.svelte';
	import { HTTPError } from '#lib/api/invidious/request';
	import { isRejectedInvidiousSession } from '#lib/api/invidious/session';
	import { isOwnBackend } from '#lib/shared/index';
	import { configBackendCache } from '#lib/stores/backend';
	import WatchParty from '#lib/components/WatchParty.svelte';
	import RemoteDialog from '#lib/components/RemoteDialog.svelte';
	import { remoteSession, remoteSheetOpen, resumeReceiver } from '#lib/remote/controller';
	import VideoQueue from '#lib/components/VideoQueue.svelte';
	import { newInterfaceActive } from '#lib/newui/state';
	import Lazy from '#lib/newui/Lazy.svelte';
	import type { ShellTools } from '#lib/newui/tools';

	let { children } = $props();

	// The new interface (and its stylesheet) loads on demand: with the switch off,
	// none of it reaches the page. See docs/NEW-UI.md, "Isolation".
	let Shell = $state<typeof import('#lib/newui/Shell.svelte').default | null>(null);
	$effect(() => {
		if ($newInterfaceActive && !import.meta.env.TIZEN_BUILD && !Shell) {
			void import('#lib/newui/Shell.svelte').then((module) => (Shell = module.default));
		}
	});

	// The document's own first screen (src/app.html) gives way once the app has one of its own.
	$effect(() => {
		if (Shell || !$newInterfaceActive) {
			requestAnimationFrame(() => document.getElementById('boot-splash')?.remove());
		}
	});

	let ContentArea = $state<typeof import('#lib/newui/ContentArea.svelte').default | null>(null);
	$effect(() => {
		if ($newInterfaceActive && !import.meta.env.TIZEN_BUILD && !ContentArea) {
			void import('#lib/newui/ContentArea.svelte').then((module) => (ContentArea = module.default));
		}
	});

	const ownBackendStore = derived([materialiousBackendStore, configBackendCache], () =>
		isOwnBackend()
	);
	const ytBackendStore = derived([backendInUseStore, ownBackendStore], () => isYTBackend());
	const showLogin = $derived(
		!!$ownBackendStore?.internalAuth || (!!$invidiousInstanceStore && !$ytBackendStore)
	);

	const accountLoggedIn = $derived(
		(!!$rawMasterKeyStore && (!!$ownBackendStore?.internalAuth || !!$materialiousBackendStore)) ||
			(!!$invidiousAuthStore && !$ownBackendStore?.internalAuth)
	);

	let mobileSearchShow = $state(false);

	// The mobile search overlay only makes sense on small screens. If the
	// viewport grows (e.g. rotating a device or resizing the window) while it
	// is open, drop it so the desktop search bar is not duplicated.
	let isSmallScreen = $state(true);
	let notifications: Notification[] = $state([]);
	const newNotifications = $derived(
		notifications.filter((video) => video.published > $notificationsClearedAtStore)
	);

	function clearNotifications() {
		notificationsClearedAtStore.set(Math.max(...newNotifications.map((video) => video.published)));
	}
	let playerIsPip = $state(false);

	// Phone width, the one the pinned player and the miniplayer card are laid out for.
	let phoneWidth = $state(false);
	$effect(() => {
		const query = matchMedia('(max-width: 55.99rem)');
		const update = () => (phoneWidth = query.matches);
		update();
		query.addEventListener('change', update);
		return () => query.removeEventListener('change', update);
	});
	// Drag the player down to the miniplayer and up out of it (new interface, phone width).
	let isAndroidPictureInPicture = $state(false);
	const playerDragMode: MiniDragMode | null = $derived(
		!import.meta.env.TIZEN_BUILD &&
			$newInterfaceActive &&
			phoneWidth &&
			!isAndroidPictureInPicture &&
			!$playerIsInWindowFullscreen
			? playerIsPip
				? 'mini'
				: $playerMiniplayerEnabled
					? 'full'
					: null
			: null
	);
	function minimisePlayer() {
		if (history.length > 1) history.back();
		else void goto(resolve('/(app)'));
	}
	function expandPlayer() {
		const active = $playerState;
		if (active?.data)
			void goto(resolveWatchPath(active.data.video.videoId, active.data.playlistId ?? undefined));
	}
	let showWatchParty = $state(page.url.searchParams.get('room') !== null);
	let showVideoQueue = $state(false);
	let showRemoteDialog = $state(false);
	let watchPartySupported = $state(isOwnBackend() !== null);
	materialiousBackendStore.subscribe(() => {
		watchPartySupported = isOwnBackend() !== null;
	});
	configBackendCache.subscribe(() => {
		watchPartySupported = isOwnBackend() !== null;
	});
	// The new interface shows the same three panels as side sheets. This layout keeps
	// owning their state; each sheet loads the first time it opens.
	let queueOpen = $state(false);
	let queueOpened = $state(false);
	let notificationsOpen = $state(false);
	let notificationsOpened = $state(false);
	let watchPartyOpen = $state(page.url.searchParams.get('room') !== null);
	// The player pulls in Shaka (0.3 MB gzipped); every other page waits for a video before paying for it.
	const loadPlayer = () => import('#lib/components/player/Player.svelte');
	const loadMiniPlayerDetails = import.meta.env.TIZEN_BUILD
		? undefined
		: () => import('#lib/newui/MiniPlayerDetails.svelte');
	const loadQueueSheet = import.meta.env.TIZEN_BUILD
		? undefined
		: () => import('#lib/newui/QueueSheet.svelte');
	const loadNotificationsSheet = import.meta.env.TIZEN_BUILD
		? undefined
		: () => import('#lib/newui/NotificationsSheet.svelte');
	const loadWatchPartySheet = import.meta.env.TIZEN_BUILD
		? undefined
		: () => import('#lib/newui/WatchPartySheet.svelte');
	// Phone as remote: the sheet and the bar load on demand, with the new interface.
	const loadRemoteSheet = import.meta.env.TIZEN_BUILD
		? undefined
		: () => import('#lib/newui/remote/RemoteSheet.svelte');
	// The old interface's settings dialog, with the pickers, import parsers and country lists
	// behind it, loads once the page is up rather than before it.
	const loadOldSettings = () => import('#lib/components/settings/Settings.svelte');
	const loadRemoteBar = import.meta.env.TIZEN_BUILD
		? undefined
		: () => import('#lib/newui/remote/RemoteBar.svelte');
	let remoteOpened = $state(false);
	$effect(() => {
		if ($remoteSheetOpen) remoteOpened = true;
	});
	$effect(() => {
		if (watchPartySupported && !import.meta.env.TIZEN_BUILD) void resumeReceiver();
	});
	const shellTools = $derived<ShellTools>({
		remote: watchPartySupported
			? {
					active: $remoteSession.receiver !== null,
					onOpen: () => remoteSheetOpen.set(true)
				}
			: undefined,
		queueCount: $videoQueueStore.length,
		onQueue: () => {
			queueOpened = true;
			queueOpen = true;
		},
		watchParty: watchPartySupported
			? {
					active: showWatchParty,
					onOpen: () => {
						showWatchParty = true;
						watchPartyOpen = true;
					}
				}
			: undefined,
		notifications:
			$invidiousAuthStore && !isYTBackend()
				? {
						count: newNotifications.length,
						onOpen: () => {
							notificationsOpened = true;
							notificationsOpen = true;
							notificationsMarkAsRead();
						}
					}
				: undefined
	});
	let leftNavElement: HTMLElement | undefined = $state();
	let lastMainFocus: HTMLElement | undefined;

	let pages = $state(getPages());
	let pictureInPictureListener: { remove: () => Promise<void> } | undefined;

	// The desktop app draws its own top toolbar unless the user picks the native title bar.
	const desktopTitleBarSupported =
		Capacitor.getPlatform() === 'electron' && window.electronAPI?.customTitleBarSupported === true;
	const customTitleBarVisible = $derived(desktopTitleBarSupported && $interfaceCustomTitleBar);
	let desktopWindowMaximized = $state(false);

	onMount(() => {
		if (!desktopTitleBarSupported) return;

		// Keep the Electron window in sync with the persisted preference.
		void window.electronAPI.setCustomTitleBar($interfaceCustomTitleBar).catch(() => {});
		void window.electronAPI
			.isWindowMaximized()
			.then((maximized) => (desktopWindowMaximized = maximized))
			.catch(() => {});
		return window.electronAPI.onWindowState((state) => (desktopWindowMaximized = state.maximized));
	});

	function windowControl(action: 'minimize' | 'maximize' | 'close') {
		window.electronAPI?.windowControl(action);
	}

	onMount(async () => {
		if (Capacitor.getPlatform() === 'android') {
			pictureInPictureListener = await AndroidPictureInPicture.addListener(
				'pictureInPictureModeChanged',
				({ isInPictureInPictureMode }) => {
					isAndroidPictureInPicture = isInPictureInPictureMode;
				}
			);
		}
	});

	onMount(() => {
		const mediaQuery = window.matchMedia('(max-width: 600px)');
		const updateSmallScreen = (event?: MediaQueryListEvent) => {
			isSmallScreen = event ? event.matches : mediaQuery.matches;
		};
		updateSmallScreen();
		mediaQuery.addEventListener('change', updateSmallScreen);
		return () => mediaQuery.removeEventListener('change', updateSmallScreen);
	});

	onDestroy(async () => {
		await pictureInPictureListener?.remove();
	});

	invidiousAuthStore.subscribe(() => {
		invalidatePersonalPlaylists();
		pages = getPages();
	});
	rawMasterKeyStore.subscribe(() => {
		invalidatePersonalPlaylists();
		pages = getPages();
	});
	backendInUseStore.subscribe(() => {
		invalidatePersonalPlaylists();
		pages = getPages();
	});

	$effect(() => {
		playerIsPip = !page.url.pathname.includes('/watch');
		if (playerIsPip) {
			playerIsInWindowFullscreen.set(false);
		}
		// The window shows the playing video whole; the page keeps its place.
		if (!isAndroidPictureInPicture) requestAnimationFrame(() => resetScroll());
	});

	$effect(() => {
		if (!isSmallScreen) mobileSearchShow = false;
	});

	async function login() {
		if (isOwnBackend()?.internalAuth) {
			goto(resolve('/(app)/login/internal'));
			return;
		}

		goto(resolve('/(app)/login/invidious'));
	}

	async function loadNotifications() {
		const checkedAuth = $invidiousAuthStore;
		const checkedInstance = $invidiousInstanceStore;
		if (!checkedAuth || !checkedInstance || isYTBackend()) return;

		const stillCurrent = () =>
			checkedAuth === $invidiousAuthStore &&
			checkedInstance === $invidiousInstanceStore &&
			!isYTBackend();

		try {
			const feed = await getFeed(100, 1);
			if (stillCurrent()) notifications = feed.notifications;
		} catch (error) {
			if (!stillCurrent()) return;
			console.error('Failed to load invidious feed', error);
			if (
				error instanceof HTTPError &&
				isRejectedInvidiousSession(error.response.status, error.apiError)
			) {
				// Keep the synchronized cloud copy; it may still be used by other devices.
				invidiousAuthStore.set(null);
				addToast({ data: { text: $_('invidiousSessionExpired'), icon: 'error' } });
			} else {
				addToast({
					data: {
						text: $_('invidiousCheckFailed'),
						icon: 'error',
						action: {
							text: $_('player.retry'),
							action: () => {
								void loadNotifications();
							}
						}
					}
				});
			}
		}
	}

	function resetScroll() {
		const main = document.querySelector('main.root');
		if (main) main.scrollTop = 0;
		document.documentElement.scrollTop = 0;
		document.body.scrollTop = 0;
	}

	onMount(async () => {
		if ($invidiousAuthStore && !isYTBackend()) {
			void loadNotifications();
		}

		if (isMaterialiousAccountActive()) {
			backendFetch('/api/user/isLoggedIn', { method: 'GET' })
				.then((resp) => {
					if (!resp.ok) materialiousLogout();
				})
				.catch(materialiousLogout);
		}

		resetScroll();
	});

	let playerPlaceholderArea: HTMLDivElement | undefined = $state();
	let playerActiveArea: HTMLDivElement | undefined = $state();

	$effect(() => {
		const el = playerPlaceholderArea ?? playerActiveArea;
		if (!el) return;

		// In native fullscreen the player container leaves the normal flow,
		// collapsing this wrapper. Use the fullscreen element's height instead
		// so dependants like double-tap zones keep their correct sizing.
		const updateHeight = () => {
			const height = document.fullscreenElement
				? document.fullscreenElement.getBoundingClientRect().height
				: el.getBoundingClientRect().height;

			document.documentElement.style.setProperty('--video-player-height', `${height + 10}px`);
		};

		const observer = new ResizeObserver(updateHeight);
		observer.observe(el);
		updateHeight();

		document.addEventListener('fullscreenchange', updateHeight);

		return () => {
			observer.disconnect();
			document.removeEventListener('fullscreenchange', updateHeight);
		};
	});

	let fullscreenExited = false;

	document.addEventListener('fullscreenchange', () => {
		if (!document.fullscreenElement) {
			fullscreenExited = true;
			setTimeout(() => {
				fullscreenExited = false;
			}, 500);
		}
	});

	Mousetrap.bind($keybindStore.closePlayer, (event) => {
		// The key closes the menu or dialog over the video, which listens for it too.
		if (event.defaultPrevented || document.querySelector(OVERLAYS)) return;
		if (fullscreenExited) return false;

		if ($playerIsInWindowFullscreen) {
			playerIsInWindowFullscreen.set(false);
			return false;
		}

		if (document.fullscreenElement) {
			document.exitFullscreen();
			return false;
		}

		if (page.url.pathname.includes('/watch')) {
			window.history.back();
			return false;
		}
	});

	Mousetrap.bind($keybindStore.pageBack, () => {
		window.history.back();
		return false;
	});

	Mousetrap.bind($keybindStore.pageForward, () => {
		window.history.forward();
		return false;
	});

	let tabBoundKeys: string[] = [];

	$effect(() => {
		const tabStoreKeys = [
			$keybindStore.tab1,
			$keybindStore.tab2,
			$keybindStore.tab3,
			$keybindStore.tab4
		];

		if (tabBoundKeys.length > 0) {
			Mousetrap.unbind(tabBoundKeys);
		}

		tabBoundKeys = [];

		tabStoreKeys.forEach((keyCombo, index) => {
			if (!keyCombo) return;
			if (index >= pages.length) return;

			tabBoundKeys.push(keyCombo);
			Mousetrap.bind(keyCombo, () => {
				const p = getPages();
				const tab = p[index];
				if (tab) {
					goto(resolvePath(tab.href));
				}
				return false;
			});
		});
	});

	onDestroy(() => {
		const unbindKeys = [
			$keybindStore.closePlayer,
			$keybindStore.pageBack,
			$keybindStore.pageForward
		];
		if (tabBoundKeys.length > 0) unbindKeys.push(...tabBoundKeys);
		Mousetrap.unbind(unbindKeys);
	});

	function handleLeftNavKeyDown(event: KeyboardEvent) {
		if (!isAndroidTv()) return;
		const keyCode = keyCodeMap[event.key];
		if (!keyCode) return;
		const target = event.target as HTMLElement;
		if (!leftNavElement?.contains(target)) return;

		if (keyCode === 38 || keyCode === 40) {
			const next = getNextFocus(target, keyCode, leftNavElement);
			if (next) {
				event.preventDefault();
				next.focus();
			}
			return;
		}

		if (keyCode === 39) {
			event.preventDefault();
			const settingsTab = document.querySelector('.tv-settings .categories [aria-selected="true"]');
			if (settingsTab instanceof HTMLElement) {
				settingsTab.focus();
				return;
			}
			const main = document.getElementById('main-content');
			if (!main) return;
			// Back to where the user was in the page, else the nearest thing to the right.
			const next =
				(lastMainFocus && main.contains(lastMainFocus) ? lastMainFocus : undefined) ??
				(getNextFocus(target, keyCode, main) as HTMLElement | undefined) ??
				main.querySelector<HTMLElement>('[tabindex], a, input, button');
			next?.focus({ preventScroll: true });
			next?.scrollIntoView({ block: 'center', inline: 'nearest' });
		}
	}

	// TV: an arrow press with nothing focused lands on the first visible card, not nowhere.
	function recoverLostFocus(event: KeyboardEvent) {
		if (!isAndroidTv() || event.defaultPrevented || !keyCodeMap[event.key]) return;
		const active = document.activeElement;
		if (active && active !== document.body && active.id !== 'main-content') return;

		const main = document.getElementById('main-content');
		const cards = Array.from(main?.querySelectorAll<HTMLElement>('article.item-select') ?? []);
		const target =
			cards.find((card) => card.getBoundingClientRect().bottom > 0) ??
			main?.querySelector<HTMLElement>('a, button, input, [tabindex="0"]') ??
			leftNavElement?.querySelector<HTMLElement>('a.active, a');
		if (!target) return;

		event.preventDefault();
		target.focus({ preventScroll: true });
		target.scrollIntoView({ block: 'nearest' });
	}
</script>

<svelte:window onkeydown={recoverLostFocus} />

{#if $newInterfaceActive}
	{#if Shell && ContentArea}
		<Shell
			content={mainContent}
			dialogs={newDialogs}
			tools={shellTools}
			{pages}
			{accountLoggedIn}
			onLogin={login}
			chromeHidden={$playerIsInWindowFullscreen || isAndroidPictureInPicture}
			homeHref={$interfaceDefaultPage}
		/>
	{/if}
{:else}
	<div class:custom-title-bar={customTitleBarVisible}>
		<nav
			id="left-nav"
			class="left m l surface-container"
			class:tv-nav={isAndroidTv()}
			class:hide-element={$playerTheatreModeIsActive ||
				$playerIsInWindowFullscreen ||
				isAndroidPictureInPicture}
			bind:this={leftNavElement}
			onkeydown={handleLeftNavKeyDown}
		>
			{#if !isAndroidTv()}
				<header class="small-padding no-margin">
					<a
						href={resolvePath($interfaceDefaultPage)}
						tabindex="-1"
						data-sveltekit-preload-data="false"
					>
						<Logo />
					</a>
				</header>
			{/if}
			{#if isAndroidTv()}
				<a
					href={resolve('/(app)/search')}
					class:active={page.url.pathname === resolve('/(app)/search')}
				>
					<i>search</i>
					<div>{$_('searchPlaceholder')}</div>
				</a>
			{/if}
			{#each pages as navPage (navPage)}
				<a
					href={resolvePath(navPage.href)}
					class:active={page.url.pathname === resolvePath(navPage.href)}
					><i>{navPage.icon}</i>
					<div>{navPage.name}</div>
				</a>
			{/each}
			{#if isAndroidTv()}
				<div class="divider"></div>
				<a
					href={resolve('/(app)/settings')}
					class:active={page.url.pathname === resolve('/(app)/settings')}
				>
					<i>settings</i>
					<div>{$_('layout.settings')}</div>
				</a>
				{#if showLogin}
					{#if !accountLoggedIn}
						<a
							onclick={login}
							href="#login"
							class:active={page.url.pathname === resolve('/(app)/login/internal') ||
								page.url.pathname === resolve('/(app)/login/invidious')}
						>
							<i>login</i>
							<div>{$_('layout.login')}</div>
						</a>
					{/if}
				{/if}
			{/if}
			{#if Capacitor.getPlatform() === 'android' && !isAndroidTv() && showLogin && !accountLoggedIn}
				<a
					href={$ownBackendStore?.internalAuth ? resolve('/(app)/login/internal') : '#login'}
					class:active={page.url.pathname === resolve('/(app)/login/internal') ||
						page.url.pathname === resolve('/(app)/login/invidious')}
					onclick={(event) => {
						event.preventDefault();
						void login();
					}}
				>
					<i>login</i>
					<div>{$_('layout.login')}</div>
				</a>
			{/if}
		</nav>
		{#if !isAndroidTv()}
			{#if customTitleBarVisible}
				<div
					class="window-title-bar"
					role="presentation"
					class:hide-element={$playerIsInWindowFullscreen}
				>
					<div class="window-controls">
						<button
							class="circle small transparent"
							aria-label={$_('layout.minimizeWindow')}
							title={$_('layout.minimizeWindow')}
							onclick={() => windowControl('minimize')}
						>
							<i>remove</i>
						</button>
						<button
							class="circle small transparent"
							aria-label={desktopWindowMaximized
								? $_('layout.restoreWindow')
								: $_('layout.maximizeWindow')}
							title={desktopWindowMaximized
								? $_('layout.restoreWindow')
								: $_('layout.maximizeWindow')}
							onclick={() => windowControl('maximize')}
						>
							<i>{desktopWindowMaximized ? 'filter_none' : 'crop_square'}</i>
						</button>
						<button
							class="circle small transparent window-close"
							aria-label={$_('layout.closeWindow')}
							title={$_('layout.closeWindow')}
							onclick={() => windowControl('close')}
						>
							<i>close</i>
						</button>
					</div>
				</div>
			{/if}
			<nav
				class="top"
				id="top-content"
				class:tv-nav={isAndroidTv()}
				class:electron-drag={customTitleBarVisible}
				class:hide-element={$playerIsInWindowFullscreen || isAndroidPictureInPicture}
			>
				{#if $playerTheatreModeIsActive}
					<header role="presentation" style="cursor: pointer;" tabindex="-1" class="small-padding">
						<a href={resolvePath($interfaceDefaultPage)}>
							<Logo />
						</a>
					</header>
				{/if}

				{#if Capacitor.getPlatform() === 'electron' || ($interfaceMobileBackButtonStore && isMobile() && !mobileSearchShow)}
					<nav class="no-space connected">
						<button
							onclick={() => window.history.back()}
							class="surface-container-highest left-round"
						>
							<i>arrow_back</i>
						</button>
						<button
							onclick={() => window.history.forward()}
							class="surface-container-highest right-round"
						>
							<i>arrow_forward</i>
						</button>
					</nav>
				{/if}

				{#if !mobileSearchShow}
					<button
						onclick={() => (mobileSearchShow = !mobileSearchShow)}
						class="transparent s circle large"
					>
						<i>search</i>
					</button>
				{/if}

				<div class="max m l"></div>

				{#if !$hideSearchStore}
					<div class="m l">
						<Search />
					</div>
				{/if}
				{#if !mobileSearchShow}
					<div class="max"></div>
				{/if}

				{#if mobileSearchShow && isSmallScreen}
					<div class="mobile-search-container s">
						<div style="width: 100%;">
							<Search autoFocus on:searchCancelled={() => (mobileSearchShow = false)} />
						</div>
					</div>
				{:else}
					<button
						class="circle large transparent"
						onclick={() => {
							if (!showVideoQueue) showVideoQueue = true;
							else ui('#dialog-video-queue');
						}}
						aria-label={$_('queue.header')}
					>
						<i>queue_music</i>
						<div class="badge secondary">{$videoQueueStore.length}</div>
						<div class="tooltip bottom">{$_('queue.header')}</div>
					</button>
					<!-- Watch parties run on the own backend -->
					{#if watchPartySupported}
						<button
							onclick={() => {
								if (!showWatchParty) showWatchParty = true;
								else ui('#dialog-watch-party');
							}}
							class="circle large transparent"
							class:active={showWatchParty}
						>
							<i>groups</i>
							<div class="tooltip bottom">{$_('watchParty.start')}</div>
						</button>
					{/if}
					{#if watchPartySupported && !import.meta.env.TIZEN_BUILD}
						<button
							class="circle large transparent"
							class:active={$remoteSession.receiver !== null}
							onclick={() => {
								if (!showRemoteDialog) showRemoteDialog = true;
								else ui('#dialog-remote');
							}}
							aria-label={$_('remote.header')}
							data-testid="old-remote"
						>
							<i>cast</i>
							<div class="tooltip bottom">{$_('remote.header')}</div>
						</button>
					{/if}
					{#if $invidiousAuthStore && !isYTBackend()}
						<button
							class="circle large transparent"
							onclick={() => {
								ui('#dialog-notifications');
								notificationsMarkAsRead();
							}}
							><i>notifications</i>
							<div class="badge secondary">
								{#if newNotifications.length > 99}
									99+
								{:else}
									{newNotifications.length}
								{/if}
							</div>
							<div class="tooltip bottom">{$_('layout.notifications')}</div>
						</button>
					{/if}
					{#if !isOwnBackend()?.requireAuth || $rawMasterKeyStore}
						<button
							class="circle large transparent"
							onclick={() => {
								refreshSyncedSettings();
								void ui('#dialog-settings');
							}}
						>
							<i>settings</i>
							<div class="tooltip bottom">{$_('layout.settings')}</div>
						</button>
					{/if}
					{#if showLogin && Capacitor.getPlatform() !== 'android'}
						{#if !accountLoggedIn}
							<button onclick={login} class="circle large transparent">
								<i>login</i>
								<div class="tooltip bottom">{$_('layout.login')}</div>
							</button>
						{/if}
					{/if}
				{/if}
			</nav>
		{/if}

		<nav
			class="bottom s"
			class:hide-element={$playerIsInWindowFullscreen || isAndroidPictureInPicture}
		>
			{#each pages as navPage (navPage)}
				<a
					class="round"
					href={resolvePath(navPage.href)}
					class:active={page.url.pathname === resolvePath(navPage.href)}
					data-sveltekit-preload-data="false"
					><i>{navPage.icon}</i>
					<span style="font-size: .8em;">{navPage.name}</span>
				</a>
			{/each}
			{#if Capacitor.getPlatform() === 'android' && !isAndroidTv() && showLogin && !accountLoggedIn}
				<a
					class="round"
					href={$ownBackendStore?.internalAuth ? resolve('/(app)/login/internal') : '#login'}
					class:active={page.url.pathname === resolve('/(app)/login/internal')}
					onclick={(event) => {
						event.preventDefault();
						void login();
					}}
				>
					<i>login</i>
					<span style="font-size: .8em;">{$_('layout.login')}</span>
				</a>
			{/if}
		</nav>

		{@render dialogs()}

		{@render mainContent()}
	</div>
{/if}

{#snippet dialogs()}
	{#if !isAndroidTv() && !$newInterfaceActive}
		<Lazy load={loadOldSettings} />
	{/if}

	<dialog class="right surface-container" id="dialog-notifications">
		<header class="row">
			<h4 class="max">{$_('layout.notifications')}</h4>
			{#if newNotifications.length > 0}
				<button class="transparent" onclick={clearNotifications}>
					<i>clear_all</i>
					<span>{$_('layout.clearNotifications')}</span>
				</button>
			{/if}
			<button class="circle transparent" data-ui="#dialog-notifications" aria-label={$_('cancel')}
				><i>close</i></button
			>
		</header>
		{#if newNotifications.length === 0}
			<p class="notifications-empty">{$_('layout.noNewNotifications')}</p>
		{:else}
			<div class="notifications-list">
				{#each newNotifications as notification (notification)}
					<article class="no-padding border notification-thumbnail">
						<Thumbnail video={notification} sideways={true}></Thumbnail>
					</article>
				{/each}
			</div>
		{/if}
	</dialog>

	{#if showWatchParty && watchPartySupported}
		<WatchParty onLeave={() => (showWatchParty = false)} />
	{/if}

	{#if showRemoteDialog}
		<RemoteDialog />
	{/if}
	{#if showVideoQueue}
		<VideoQueue />
	{/if}
{/snippet}

{#snippet newDialogs()}
	{#if queueOpened}
		<Lazy
			load={loadQueueSheet}
			open={queueOpen}
			onOpenChange={(value: boolean) => (queueOpen = value)}
		/>
	{/if}
	{#if notificationsOpened}
		<Lazy
			load={loadNotificationsSheet}
			open={notificationsOpen}
			onOpenChange={(value: boolean) => (notificationsOpen = value)}
			notifications={newNotifications}
			onclear={clearNotifications}
		/>
	{/if}
	{#if remoteOpened || $remoteSession.receiver}
		<Lazy
			load={loadRemoteSheet}
			open={$remoteSheetOpen}
			onOpenChange={(value: boolean) => remoteSheetOpen.set(value)}
		/>
		{#if $remoteSession.receiver}<Lazy load={loadRemoteBar} />{/if}
	{/if}
	{#if showWatchParty && watchPartySupported}
		<Lazy
			load={loadWatchPartySheet}
			open={watchPartyOpen}
			onOpenChange={(value: boolean) => (watchPartyOpen = value)}
			onLeave={() => (showWatchParty = false)}
		/>
	{/if}
{/snippet}

{#snippet mainContent()}
	<!-- The new interface's shell is already the page's <main>. -->
	<svelte:element
		this={$newInterfaceActive ? 'div' : 'main'}
		id="main-content"
		tabindex={isAndroidTv() ? -1 : 0}
		onfocusin={(event: FocusEvent) => (lastMainFocus = event.target as HTMLElement)}
		class="responsive max root"
		class:full-window-main={$playerIsInWindowFullscreen}
		class:android-pip-main={isAndroidPictureInPicture}
	>
		{#if $newInterfaceActive && ContentArea}
			<ContentArea>{@render mainBody()}</ContentArea>
		{:else}
			{@render mainBody()}
		{/if}
	</svelte:element>
{/snippet}

{#snippet mainBody()}
	{#if $playerLoadingStore && !$playerState}
		<div
			class:grid={!$newInterfaceActive}
			data-newui-player={$newInterfaceActive && !playerIsPip ? '' : undefined}
		>
			<div
				class:pip={playerIsPip}
				class:s12={!playerIsPip && !$newInterfaceActive}
				class:m12={!playerIsPip && !$newInterfaceActive}
				class:l12={($playerTheatreModeIsActive || $playerIsInWindowFullscreen) &&
					!playerIsPip &&
					!$newInterfaceActive}
				class:l9={!$playerTheatreModeIsActive &&
					!$playerIsInWindowFullscreen &&
					!playerIsPip &&
					!$newInterfaceActive}
			>
				<div class="pip-info">
					<div class="player" bind:this={playerPlaceholderArea}>
						<div class="player-placeholder">
							<progress class="circle large indeterminate"></progress>
						</div>
					</div>
				</div>
			</div>
		</div>
	{/if}
	{#if $playerState?.data}
		{@const activePlayer = $playerState}
		<div
			class:grid={!$newInterfaceActive}
			data-newui-player={$newInterfaceActive && !playerIsPip ? '' : undefined}
		>
			<div
				class:pip={playerIsPip}
				class:s12={!playerIsPip && !$newInterfaceActive}
				class:m12={!playerIsPip && !$newInterfaceActive}
				class:l12={($playerTheatreModeIsActive || $playerIsInWindowFullscreen) &&
					!playerIsPip &&
					!$newInterfaceActive}
				class:l9={!$playerTheatreModeIsActive &&
					!$playerIsInWindowFullscreen &&
					!playerIsPip &&
					!$newInterfaceActive}
				data-drag={playerDragMode}
				use:miniDrag={{
					mode: playerDragMode,
					blocked: () => !!document.fullscreenElement,
					onMinimise: minimisePlayer,
					onExpand: expandPlayer,
					onDismiss: () => playerState.set(undefined)
				}}
			>
				<div class="pip-info">
					<div class="player" bind:this={playerActiveArea}>
						{#key activePlayer.data.video.videoId}
							<Lazy
								load={() => {
									const id = activePlayer.data.video.videoId;
									startupMarkOnce(id, 'player-chunk-requested');
									return loadPlayer().then((module) => {
										startupMarkOnce(id, 'player-chunk');
										return module;
									});
								}}
								data={activePlayer.data}
								{playerIsPip}
								{isAndroidPictureInPicture}
							/>
						{/key}
						{#if playerIsPip}
							<a
								class="pip-video-link"
								href={resolveWatchPath(
									activePlayer.data.video.videoId,
									activePlayer.data.playlistId ?? undefined
								)}
								aria-label={activePlayer.data.video.title}
							></a>
						{/if}
					</div>
					{#if playerIsPip}
						<div class="pip-details">
							{#if $newInterfaceActive}
								<Lazy load={loadMiniPlayerDetails} {activePlayer} />
							{:else}
								<PlayerPip {activePlayer} />
							{/if}
						</div>
					{/if}
				</div>
			</div>
		</div>
	{/if}

	<!-- The picture-in-picture window shows the player and nothing else. -->
	{#if !isAndroidPictureInPicture}
		<!-- A search filter changes the address alone: the page stays, and so does the focus on it. -->
		{#await navigating.to?.route.id === '/(app)/search/[searchQuery]' && navigating.from?.url.pathname === navigating.to.url.pathname ? null : navigating.complete}
			<PageLoading />
			<!-- eslint-disable-next-line  @typescript-eslint/no-unused-vars -->
		{:then _}
			{@render children?.()}
		{/await}

		{#if !$newInterfaceActive}<Toast />{/if}
	{/if}
{/snippet}

<style>
	.hide-element {
		display: none !important;
	}

	/*
	 * The picture-in-picture window shows the playing video alone, painted edge
	 * to edge: the page around it would show as a band beside the window's
	 * rounded video surface. The player page only, as the normal layout goes.
	 */
	main.android-pip-main {
		max-width: none;
		padding: 0;
		background-color: black;
	}

	main.android-pip-main > .grid > * {
		width: 100%;
		max-width: none;
	}

	.electron-drag {
		-webkit-app-region: drag;
	}

	.electron-drag :global(a),
	.electron-drag :global(button),
	.electron-drag :global(input),
	.electron-drag :global(.field),
	.electron-drag :global(.chip) {
		-webkit-app-region: no-drag;
	}

	/*
	 * Drag regions are hit-tested by the OS, ignoring z-index, so they swallow
	 * clicks on overlays rendered above the nav. Disable dragging while a
	 * dialog/overlay/menu is open so clicking the backdrop can close it.
	 */
	:global(body:has(dialog[open], .overlay.active, menu.active)) .electron-drag {
		-webkit-app-region: no-drag;
	}

	/* Slim window bar across the full width; the side nav starts below it. */
	.custom-title-bar:has(> main) {
		grid-template-rows: auto auto auto minmax(0, 1fr) auto auto;
		grid-template-areas:
			'titlebar titlebar titlebar'
			'left top right'
			'left header right'
			'left main right'
			'left footer right'
			'left bottom right';
	}

	.custom-title-bar:has(> main) nav.left {
		block-size: auto;
	}

	.window-title-bar {
		grid-area: titlebar;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		block-size: 2rem;
		padding-inline: 0.25rem;
		background-color: var(--surface);
		-webkit-app-region: drag;
	}

	.window-controls {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		-webkit-app-region: no-drag;
	}

	.window-controls button {
		margin: 0;
	}

	.window-controls i {
		font-size: 1.125rem;
	}

	.window-controls button.window-close:hover {
		background-color: var(--error);
		color: var(--on-error);
	}

	.tv-nav {
		min-inline-size: 0.5rem;
		padding: 0.5rem 1.5rem;
	}

	.pip {
		position: fixed;
		bottom: 10px;
		right: 30px;
		width: 400px;
		z-index: 99999;
		padding: 1em;
		border: 0.0625rem solid var(--outline-variant);
		background-color: var(--surface-container-low);
		color: var(--on-surface);
		border-radius: 0.75rem;
	}

	.player {
		display: flex;
		justify-content: center;
		position: relative;
	}

	[data-drag] {
		touch-action: none;
	}

	.pip-video-link {
		position: absolute;
		inset: 0;
		z-index: 1;
	}

	#dialog-notifications {
		width: min(32rem, calc(100vw - 2rem));
		max-width: 100%;
		padding: 1rem;
	}

	#dialog-notifications header {
		align-items: center;
		margin-bottom: 1rem;
	}

	#dialog-notifications h4 {
		margin: 0 0 0.75rem;
	}

	.notifications-list {
		display: grid;
		gap: 0.75rem;
	}

	.notification-thumbnail {
		width: 100%;
		min-width: 0;
		margin: 0;
		background: var(--surface-container-highest);
	}

	.notifications-empty {
		opacity: 0.7;
	}

	@media only screen and (max-width: 993px) {
		.full-window-main {
			padding: 0;
			max-width: 100%;
		}

		.pip {
			width: 100%;
			bottom: 100px;
			right: 0px;
			padding: 0.5rem;
		}

		.pip > .pip-info > .player {
			flex: 0 0 40%;
			max-width: 150px;
			align-self: center;
		}

		.pip > .pip-info {
			display: flex;
			align-items: flex-start;
			gap: 0.5rem;
		}

		.pip-details {
			flex: 1;
			min-width: 0;
		}
	}

	.mobile-search-container {
		flex: 1;
		min-width: 0;
	}

	.player-placeholder {
		aspect-ratio: 16 / 9;
		max-height: 80vh;
		max-width: calc(80vh * 16 / 9);
		width: 100%;
		background-color: black;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: var(--border-radius);
	}

	/* The player chunk can arrive after the page: its area keeps the placeholder's size until then.
	   Its own rule: a browser without :has (the TV) drops the whole rule, not the placeholder's. */
	:not(.pip) > .pip-info > .player:not(:has(*)) {
		aspect-ratio: 16 / 9;
		max-height: 80vh;
		max-width: calc(80vh * 16 / 9);
		width: 100%;
		background-color: black;
		border-radius: var(--border-radius);
	}
</style>
