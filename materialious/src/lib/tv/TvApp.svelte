<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import { getNextFocus } from '@bbc/tv-lrud-spatial';
	import { _ } from '#lib/i18n/index';
	import { exitTizenApp, registerTizenKeys } from '#lib/tizen/keys';
	import { isAddingAccount } from '#lib/auth';
	import { activeProfileIdStore, profilesStore } from '#lib/profiles/store';
	import { GUEST_PROFILE_ID } from '#lib/profiles/credentialKeys';
	import { currentBook, pickerWanted } from '#lib/newui/state';
	import { shouldShowPicker } from '#lib/newui/book';
	import { invidiousAuthStore, rawMasterKeyStore } from '#lib/store';
	import { reveal } from './scroll';
	import { localeFormat } from './format';
	import { setTvFormat } from './items';
	import CardMenu from './CardMenu.svelte';
	import Channels from './Channels.svelte';
	import ChannelPage from './ChannelPage.svelte';
	import History from './History.svelte';
	import Home from './Home.svelte';
	import Library from './Library.svelte';
	import PlaylistPage from './PlaylistPage.svelte';
	import Playlists from './Playlists.svelte';
	import ProfileChooser from './ProfileChooser.svelte';
	import Rail from './Rail.svelte';
	import Search from './Search.svelte';
	import Settings from './Settings.svelte';
	import SignIn from './SignIn.svelte';
	import Subscriptions from './Subscriptions.svelte';
	import Watch from './Watch.svelte';
	import { tvReceiver } from './remote';
	import { ARROW_CODE, tvKey, type TvKey } from './keys';
	import {
		bootTarget,
		cardItems,
		cardMenu,
		cardMenuOpener,
		flushGone,
		offerKey,
		openVideo,
		overlay,
		pop,
		runBack,
		setRoot,
		settled,
		showToast,
		stack,
		toast
	} from './nav';
	import './tv.css';

	setTvFormat(localeFormat);

	let phase = $state<'boot' | 'picker' | 'signin' | 'app'>('boot');
	// The picker was asked for from inside the app, so Back returns there instead of leaving.
	let pickerFromPanel = false;
	let adding = $state(false);
	let root: HTMLElement | undefined = $state();
	let exitArmed = false;
	let exitTimer: ReturnType<typeof setTimeout> | undefined;

	const guest = $derived($activeProfileIdStore === GUEST_PROFILE_ID);
	const signedIn = $derived(!!$rawMasterKeyStore || !!$invidiousAuthStore);
	const top = $derived($stack[$stack.length - 1]);
	const watching = $derived(phase === 'app' && top?.kind === 'watch');

	function afterChoice() {
		pickerFromPanel = false;
		phase = guest || signedIn ? 'app' : 'signin';
	}

	// The set may be switched off from here: what waits to be recorded is recorded now.
	onMount(() => {
		const hidden = () => document.hidden && flushGone();
		document.addEventListener('visibilitychange', hidden);
		return () => document.removeEventListener('visibilitychange', hidden);
	});

	onMount(() => {
		// The debug beacon opens a video the way a card does (`TIZEN_DEBUG_BEACON` builds only).
		const debug = window as unknown as { __tizenBeacon?: boolean; __tvOpen?: typeof openVideo };
		if (debug.__tizenBeacon) debug.__tvOpen = openVideo;
		registerTizenKeys();
		adding = isAddingAccount();
		if (adding) phase = 'signin';
		else if (pickerWanted()) phase = 'picker';
		else phase = guest || signedIn ? 'app' : 'signin';

		if (phase === 'app' && bootTarget.video) {
			openVideo(bootTarget.video.videoId, bootTarget.video.playlistId);
			bootTarget.video = null;
		}
	});

	// The phone-as-remote relay needs a session: guests have none.
	$effect(() => {
		if (phase !== 'app' || guest || !signedIn) return;
		const remote = tvReceiver();
		remote.start();
		return () => remote.stop();
	});

	function focusFirst(scope: HTMLElement) {
		const target = Array.from(
			scope.querySelectorAll<HTMLElement>('button, a[href], [tabindex]:not([tabindex="-1"]), input')
		).find((element) => {
			if (element.closest('.lrud-ignore')) return false;
			// Home opens on its first card; the topic chips above it are one key press up.
			if (element.closest('.tv-hero-chips')) return false;
			const box = element.getBoundingClientRect();
			return box.width > 0 && box.height > 0;
		});
		target?.focus({ preventScroll: true });
		return !!target;
	}

	function modal(): HTMLElement | null {
		const all = root?.querySelectorAll<HTMLElement>('[data-tv-modal]');
		return all && all.length ? all[all.length - 1] : null;
	}

	// Whatever is on screen needs focus somewhere: contents arrive late, so ask until it has.
	let focusTimer: ReturnType<typeof setInterval> | undefined;
	function ensureFocus() {
		clearInterval(focusTimer);
		let tries = 0;
		focusTimer = setInterval(() => {
			tries++;
			if (!root || tries > 40) return clearInterval(focusTimer);
			const scope = modal() ?? (root.querySelector('.tv-screen-top') as HTMLElement | null) ?? root;
			const active = document.activeElement as HTMLElement | null;
			if (active && active !== document.body && scope.contains(active))
				return clearInterval(focusTimer);
			if (watching) return clearInterval(focusTimer);
			if (focusFirst(scope)) clearInterval(focusTimer);
		}, 120);
	}

	$effect(() => {
		void phase;
		void top?.uid;
		void $overlay;
		void tick().then(ensureFocus);
	});

	// A retried load that settles has taken the focused Retry with it: on to Retry again, or to what came.
	$effect(() => {
		void $settled;
		void tick().then(() => {
			if (document.activeElement !== document.body) return;
			const page = root?.querySelector(watching ? '.tv-watch' : '.tv-screen-top');
			const next =
				page?.querySelector<HTMLElement>('.tv-status button') ??
				(watching ? null : page?.querySelector<HTMLElement>('.tv-card'));
			if (next && !modal()) next.focus({ preventScroll: true });
			else ensureFocus();
		});
	});

	// Coming back to a screen puts focus back on the card it was left from.
	let lastTop = -1;
	$effect(() => {
		const entry = top;
		if (!entry || entry.uid === lastTop) return;
		const returning = $stack.length > 0 && lastTop !== -1 && entry.returnFocus?.isConnected;
		lastTop = entry.uid;
		if (returning) void tick().then(() => entry.returnFocus?.focus({ preventScroll: true }));
	});

	// Focus memory: a row gives focus back to the card it last held, and so does a
	// screen when Right leaves the rail for it.
	const lastInRow = new WeakMap<Element, HTMLElement>();
	const lastInScreen = new WeakMap<Element, HTMLElement>();

	function onfocusin(event: FocusEvent) {
		const target = event.target as HTMLElement;
		const rowOf = target.closest('.tv-row');
		if (rowOf) lastInRow.set(rowOf, target);
		const screenOf = target.closest('.tv-screen');
		if (screenOf) lastInScreen.set(screenOf, target);
		if (!target.closest('.tv-home .tv-row-title')) reveal(target);
	}

	function move(direction: 'up' | 'down' | 'left' | 'right') {
		if (!root) return;
		const scope =
			modal() ??
			(watching
				? (root.querySelector('.tv-watch') as HTMLElement)
				: phase === 'app'
					? (root.querySelector('.tv-shell') as HTMLElement)
					: root) ??
			root;
		const active = document.activeElement as HTMLElement | null;
		if (!active || active === document.body || !scope.contains(active)) {
			focusFirst(scope);
			return;
		}
		// An open rail overlaps the first column of the page: Up and Down stay among its buttons.
		if ((direction === 'up' || direction === 'down') && active.closest('.tv-rail')) {
			const buttons = Array.from(root.querySelectorAll<HTMLElement>('.tv-rail .tv-rail-btn'));
			const to = buttons[buttons.indexOf(active) + (direction === 'down' ? 1 : -1)];
			to?.focus({ preventScroll: true });
			return;
		}
		let next = getNextFocus(active, ARROW_CODE[direction], scope);
		if (next instanceof HTMLElement) {
			const row = next.closest('.tv-row');
			if (
				(direction === 'up' || direction === 'down') &&
				row &&
				row !== active.closest('.tv-row')
			) {
				const memory = lastInRow.get(row);
				if (memory && memory.isConnected) next = memory;
			}
			if (direction === 'right' && active.closest('.tv-rail') && !next.closest('.tv-rail')) {
				const screen = next.closest('.tv-screen');
				const memory = screen ? lastInScreen.get(screen) : undefined;
				if (memory && memory.isConnected) next = memory;
			}
		}
		// Up from the cards reaches the strip at the chip that is chosen (All, at the start).
		if (direction === 'up' && next instanceof HTMLElement && !active.closest('.tv-tabs')) {
			const strip = next.closest('.tv-tabs');
			const chosen = strip?.querySelector<HTMLElement>('.tv-tab-on');
			if (chosen) next = chosen;
		}
		// Left from a screen enters the rail at the entry of that screen, as YouTube's sidebar
		// does, so Search, Library and the profile are a fixed few presses from anywhere.
		if (
			direction === 'left' &&
			next instanceof HTMLElement &&
			next.closest('.tv-rail') &&
			!active.closest('.tv-rail')
		) {
			const current = root.querySelector<HTMLElement>('.tv-rail-active');
			if (current) next = current;
		}
		// Up or Down past the end of a list stays there; only Left reaches the rail.
		const verticalIntoRail =
			(direction === 'up' || direction === 'down') &&
			next instanceof HTMLElement &&
			!!next.closest('.tv-rail') &&
			!active.closest('.tv-rail');
		if (next instanceof HTMLElement && !verticalIntoRail) {
			next.focus({ preventScroll: true });
		}
	}

	function confirmExit() {
		if (exitArmed) {
			exitTizenApp();
			return;
		}
		exitArmed = true;
		showToast($_('tv.pressBackAgain'));
		clearTimeout(exitTimer);
		exitTimer = setTimeout(() => (exitArmed = false), 2600);
	}

	function back() {
		if (runBack()) return;
		if ($overlay) {
			overlay.set(null);
			return;
		}
		if (phase === 'picker' && pickerFromPanel) {
			pickerFromPanel = false;
			phase = 'app';
			return;
		}
		if (phase !== 'app') return confirmExit();
		if (pop()) return;
		if (top && top.kind !== 'home') {
			setRoot({ kind: 'home' });
			return;
		}
		if (shouldShowPicker(currentBook(), false) || $profilesStore.length > 1) {
			phase = 'picker';
			return;
		}
		confirmExit();
	}

	// A card opens on release; holding it past this long opens its actions menu instead.
	const LONG_PRESS = 550;
	let press: { element: HTMLElement; at: number; fired: boolean } | null = null;

	function openCardMenu(element: Element | null) {
		const card = element?.closest('.tv-card');
		const item = card ? cardItems.get(card) : undefined;
		if (item) {
			menuOpener = card as HTMLElement;
			cardMenuOpener.element = menuOpener;
			cardMenu.set(item);
		}
	}

	// The actions menu hands focus back to the card it was opened from.
	let menuOpener: HTMLElement | null = null;
	$effect(() => {
		if ($cardMenu) return;
		const opener = menuOpener;
		menuOpener = null;
		if (!opener) return;
		void tick().then(() => {
			if (opener.isConnected) opener.focus({ preventScroll: true });
			else ensureFocus();
		});
	});

	function onKeyUp(event: KeyboardEvent) {
		if (tvKey(event) !== 'ok' || !press) return;
		const held = press;
		press = null;
		if (held.fired || !held.element.isConnected || document.activeElement !== held.element) return;
		// A remote that sends no key repeat (a held key reported as one press and one release)
		// still means a long press: the time between the two says so.
		if (Date.now() - held.at >= LONG_PRESS) openCardMenu(held.element);
		else held.element.click();
	}

	function onKeyDown(event: KeyboardEvent) {
		if (event.ctrlKey || event.altKey || event.metaKey) return;
		const key: TvKey | undefined = tvKey(event);
		if (!key) return;
		if (key === 'menu' && !watching && !$cardMenu) {
			event.preventDefault();
			if (!event.repeat) openCardMenu(document.activeElement);
			return;
		}
		if (offerKey(event, key)) {
			event.preventDefault();
			return;
		}
		if (key === 'back') {
			event.preventDefault();
			if (!event.repeat) back();
			return;
		}
		if (key === 'ok') {
			const active = document.activeElement as HTMLElement | null;
			if (!active || active === document.body) return;
			event.preventDefault();
			if (active.classList.contains('tv-card') && !watching && !$cardMenu) {
				if (!event.repeat) press = { element: active, at: Date.now(), fired: false };
				else if (press && !press.fired && Date.now() - press.at >= LONG_PRESS) {
					press.fired = true;
					openCardMenu(active);
				}
				return;
			}
			// A held delete key keeps deleting.
			if (!event.repeat || active.classList.contains('tv-key-back')) active.click();
			return;
		}
		if (key === 'up' || key === 'down' || key === 'left' || key === 'right') {
			event.preventDefault();
			move(key);
		}
	}

	onDestroy(() => {
		clearInterval(focusTimer);
		clearTimeout(exitTimer);
	});
</script>

<svelte:window onkeydown={onKeyDown} onkeyup={onKeyUp} />

<div class="tv-root" bind:this={root} {onfocusin}>
	{#if phase === 'picker'}
		<ProfileChooser mode="screen" onclose={() => {}} onpicked={afterChoice} />
	{:else if phase === 'signin'}
		<SignIn {adding} oncancel={() => (phase = 'picker')} />
	{:else if phase === 'app'}
		<div class="tv-shell" class:tv-shell-away={watching} class:lrud-ignore={watching}>
			{#if !watching}<Rail />{/if}
			{#each $stack as entry (entry.uid)}
				{@const isTop = entry.uid === top?.uid}
				<div
					class="tv-screen"
					class:tv-screen-top={isTop}
					class:lrud-ignore={!isTop}
					class:tv-screen-hidden={!isTop}
				>
					{#if entry.kind === 'home'}
						<Home />
					{:else if entry.kind === 'subs'}
						<Subscriptions />
					{:else if entry.kind === 'channels'}
						<Channels />
					{:else if entry.kind === 'library'}
						<Library tab={entry.tab} />
					{:else if entry.kind === 'search'}
						<Search initial={entry.query ?? ''} />
					{:else if entry.kind === 'channel'}
						<ChannelPage id={entry.id} name={entry.name} />
					{:else if entry.kind === 'playlists'}
						<Playlists />
					{:else if entry.kind === 'playlist'}
						<PlaylistPage id={entry.id} title={entry.title} />
					{:else if entry.kind === 'history'}
						<History />
					{:else if entry.kind === 'settings'}
						<Settings />
					{/if}
				</div>
			{/each}
		</div>
		{#if top?.kind === 'watch'}
			{#key top.uid}
				<Watch
					videoId={top.videoId}
					playlistId={top.playlistId ?? null}
					startTime={top.time}
					startHeld={top.held ?? false}
					startPaused={top.paused ?? false}
					short={top.short ?? false}
					shortIds={top.shortIds ?? []}
					played={top.played ?? []}
				/>
			{/key}
		{/if}
		{#if $cardMenu}
			<div class="tv-scrim"></div>
			{#key $cardMenu.id}<CardMenu item={$cardMenu} />{/key}
		{/if}
		{#if $overlay === 'profiles'}
			<div class="tv-scrim"></div>
			<ProfileChooser
				mode="panel"
				onclose={() => {
					overlay.set(null);
					pickerFromPanel = true;
					phase = 'picker';
				}}
				onpicked={() => overlay.set(null)}
			/>
		{/if}
	{/if}
	{#if $toast}<div class="tv-toast" class:tv-toast-watch={watching}>{$toast}</div>{/if}
</div>
