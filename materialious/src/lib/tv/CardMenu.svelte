<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { addPlaylistVideo, deleteWatchHistoryItem, getPersonalPlaylists } from '#lib/api/index';
	import type { PlaylistPage } from '#lib/api/model';
	import { invidiousAuthStore, rawMasterKeyStore, videoQueueStore } from '#lib/store';
	import { openItem } from './open';
	import { cardMenu, push, registerBack, removedHistory, showToast } from './nav';
	import type { TvItem } from './items';
	import { WATCH_LATER } from './lists';

	let { item }: { item: TvItem } = $props();

	let step = $state<'actions' | 'save'>('actions');
	let playlists = $state<PlaylistPage[] | null>(null);
	let root: HTMLElement | undefined = $state();

	const signedIn = $derived(!!$rawMasterKeyStore || !!$invidiousAuthStore);
	const isVideo = $derived(item.kind === 'video');
	const inHistory = $derived(item.kind === 'video' && item.historyEntry === true);

	function focusFirst() {
		void tick().then(() => root?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true }));
	}

	function close() {
		cardMenu.set(null);
	}

	async function openSave() {
		step = 'save';
		focusFirst();
		try {
			playlists = await getPersonalPlaylists();
		} catch {
			playlists = [];
		}
		focusFirst();
	}

	// One press to Watch later; an account without that list gets the list of lists.
	async function saveLater() {
		try {
			const list = (await getPersonalPlaylists()).find((entry) =>
				WATCH_LATER(entry.playlistId, entry.title)
			);
			if (list) return void (await saveTo(list));
		} catch {
			// The list of lists below says what is wrong.
		}
		void openSave();
	}

	async function saveTo(list: PlaylistPage) {
		try {
			await addPlaylistVideo(list.playlistId, item.id);
			showToast($_('tv.savedTo', { name: list.title }));
		} catch {
			showToast($_('tv.loadFailed'));
		}
		close();
	}

	// The queue is what Next plays before the recommendations (Watch.svelte, playNext).
	function queue(first: boolean) {
		const entry = { videoId: item.id, title: item.title, author: item.channel };
		videoQueueStore.update((list) => {
			const rest = list.filter((queued) => queued.videoId !== entry.videoId);
			return first ? [entry, ...rest] : [...rest, entry];
		});
		showToast($_(first ? 'tv.queuedNext' : 'tv.queued'));
		close();
	}

	async function removeFromHistory() {
		try {
			await deleteWatchHistoryItem(item.id);
			removedHistory.set(item.id);
		} catch {
			showToast($_('tv.loadFailed'));
		}
		close();
	}

	onMount(() => {
		focusFirst();
		return registerBack(() => {
			if (step === 'save') {
				step = 'actions';
				focusFirst();
			} else close();
			return true;
		});
	});
</script>

<div class="tv-cardmenu" data-tv-modal bind:this={root}>
	<div class="tv-menu-title">{$_('tv.actions')}</div>
	<div class="tv-cardmenu-sub">{item.title}</div>
	{#if step === 'actions'}
		<button
			class="tv-menu-row"
			onclick={() => {
				close();
				openItem(item);
			}}
		>
			<span>{isVideo ? $_('player.playNow') : $_('newUi.select')}</span>
		</button>
		{#if isVideo}
			<button class="tv-menu-row" onclick={() => queue(true)}>
				<span>{$_('tv.playNext')}</span>
			</button>
			<button class="tv-menu-row" onclick={() => queue(false)}>
				<span>{$_('tv.addToQueue')}</span>
			</button>
		{/if}
		{#if isVideo && signedIn}
			<button class="tv-menu-row" onclick={() => void saveLater()}>
				<span>{$_('tv.watchLater')}</span>
			</button>
			<button class="tv-menu-row" onclick={() => void openSave()}>
				<span>{$_('tv.addToPlaylist')}</span>
			</button>
		{/if}
		{#if isVideo && item.channelId}
			<button
				class="tv-menu-row"
				onclick={() => {
					close();
					push({ kind: 'channel', id: item.channelId, name: item.channel });
				}}
			>
				<span>{$_('newUi.openChannel')}</span>
			</button>
		{/if}
		{#if inHistory}
			<button class="tv-menu-row" onclick={() => void removeFromHistory()}>
				<span>{$_('newUi.remove')}</span>
			</button>
		{/if}
	{:else if playlists === null}
		<div class="tv-menu-note"><span class="tv-spinner"></span></div>
	{:else if playlists.length === 0}
		<div class="tv-menu-note">{$_('player.noPlaylists')}</div>
	{:else}
		{#each playlists as list (list.playlistId)}
			<button class="tv-menu-row" onclick={() => void saveTo(list)}>
				<span>{list.title}</span>
			</button>
		{/each}
	{/if}
</div>
