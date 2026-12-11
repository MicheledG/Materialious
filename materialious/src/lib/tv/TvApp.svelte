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
	import { loadAgeLocale, localeFormat } from './format';
	import { setTvFormat } from './items';
	import ChannelPage from './ChannelPage.svelte';
	import History from './History.svelte';
	import Home from './Home.svelte';
	import PlaylistPage from './PlaylistPage.svelte';
	import Playlists from './Playlists.svelte';
	import ProfileChooser from './ProfileChooser.svelte';
	import Rail from './Rail.svelte';
	import Search from './Search.svelte';
	import Settings from './Settings.svelte';
	import SignIn from './SignIn.svelte';
	import Subscriptions from './Subscriptions.svelte';
	import Watch from './Watch.svelte';
	import { ARROW_CODE, tvKey, type TvKey } from './keys';
	import {
		bootTarget,
		offerKey,
		openVideo,
		overlay,
		pop,
		runBack,
		setRoot,
		showToast,
		stack,
		toast
	} from './nav';
	import './tv.css';

	setTvFormat(localeFormat);

	let phase = $state<'boot' | 'picker' | 'signin' | 'app'>('boot');
	let adding = $state(false);
	let root: HTMLElement | undefined = $state();
	let exitArmed = false;
	let exitTimer: ReturnType<typeof setTimeout> | undefined;

	const guest = $derived($activeProfileIdStore === GUEST_PROFILE_ID);
	const signedIn = $derived(!!$rawMasterKeyStore || !!$invidiousAuthStore);
	const top = $derived($stack[$stack.length - 1]);
	const watching = $derived(phase === 'app' && top?.kind === 'watch');

	function afterChoice() {
		phase = guest || signedIn ? 'app' : 'signin';
	}

	onMount(async () => {
		await loadAgeLocale();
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

	// A sign-in that finishes without a reload (the device was already registered).
	$effect(() => {
		if (phase === 'signin' && !adding && (signedIn || guest)) phase = 'app';
	});

	function focusFirst(scope: HTMLElement) {
		const target = Array.from(
			scope.querySelectorAll<HTMLElement>('button, a[href], [tabindex]:not([tabindex="-1"]), input')
		).find((element) => {
			if (element.closest('.lrud-ignore')) return false;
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
			if (active && active !== document.body && scope.contains(active)) return clearInterval(focusTimer);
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

	// Coming back to a screen puts focus back on the card it was left from.
	let lastTop = -1;
	$effect(() => {
		const entry = top;
		if (!entry || entry.uid === lastTop) return;
		const returning = $stack.length > 0 && lastTop !== -1 && entry.returnFocus?.isConnected;
		lastTop = entry.uid;
		if (returning) void tick().then(() => entry.returnFocus?.focus({ preventScroll: true }));
	});

	function onfocusin(event: FocusEvent) {
		const target = event.target as HTMLElement;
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
		const next = getNextFocus(active, ARROW_CODE[direction], scope);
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

	function onKeyDown(event: KeyboardEvent) {
		if (event.ctrlKey || event.altKey || event.metaKey) return;
		const key: TvKey | undefined = tvKey(event);
		if (!key) return;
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
			if (!event.repeat) active.click();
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

<svelte:window onkeydown={onKeyDown} />

<div class="tv-root" bind:this={root} {onfocusin}>
	{#if phase === 'picker'}
		<ProfileChooser mode="screen" onclose={() => {}} onpicked={afterChoice} />
	{:else if phase === 'signin'}
		<SignIn {adding} oncancel={() => (phase = 'picker')} />
	{:else if phase === 'app'}
		<div class="tv-shell" class:lrud-ignore={watching}>
			{#if !watching}<Rail />{/if}
			{#each $stack as entry (entry.uid)}
				{@const isTop = entry.uid === top?.uid}
				<div class="tv-screen" class:tv-screen-top={isTop} class:lrud-ignore={!isTop} class:tv-screen-hidden={!isTop}>
					{#if entry.kind === 'home'}
						<Home />
					{:else if entry.kind === 'subs'}
						<Subscriptions />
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
				<Watch videoId={top.videoId} playlistId={top.playlistId ?? null} startTime={top.time} />
			{/key}
		{/if}
		{#if $overlay === 'profiles'}
			<div class="tv-scrim"></div>
			<ProfileChooser
				mode="panel"
				onclose={() => {
					overlay.set(null);
					phase = 'picker';
				}}
				onpicked={() => overlay.set(null)}
			/>
		{/if}
	{/if}
	{#if $toast}<div class="tv-toast">{$toast}</div>{/if}
</div>
