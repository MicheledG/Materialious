<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import {
		addPlaylistVideo,
		deleteUnsubscribe,
		deleteWatchHistoryItem,
		getPersonalPlaylists,
		refreshPersonalPlaylists,
		removePlaylistVideo
	} from '#lib/api/index';
	import type { PlaylistPage } from '#lib/api/model';
	import { invidiousAuthStore, rawMasterKeyStore, videoQueueStore } from '#lib/store';
	import { priorityOf } from '#lib/feed/engine/profile';
	import { dontRecommendChannel, notInterested, prioritise } from '#lib/feed/feedActions';
	import { reasonText } from '#lib/feed/homeModel';
	import { feedProfileStore } from '#lib/feed/profileStore';
	import { get } from 'svelte/store';
	import { openItem } from './open';
	import {
		cardMenu,
		cardMenuOpener,
		push,
		registerBack,
		removedFromList,
		removedHistory,
		showToast,
		unsubscribed
	} from './nav';
	import { likedIds } from '#lib/liked';
	import type { TvItem } from './items';
	import { WATCH_LATER } from './lists';

	let { item }: { item: TvItem } = $props();

	let step = $state<'actions' | 'save' | 'unsubscribe'>('actions');
	let playlists = $state<PlaylistPage[] | null>(null);
	let root: HTMLElement | undefined = $state();

	const signedIn = $derived(!!$rawMasterKeyStore || !!$invidiousAuthStore);
	const isVideo = $derived(item.kind === 'video');
	const inHistory = $derived(item.kind === 'video' && item.historyEntry === true);

	function focusFirst() {
		void tick().then(() =>
			root?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
		);
	}

	function close() {
		cardMenu.set(null);
	}

	let playlistsFailed = $state(false);
	async function openSave() {
		step = 'save';
		playlists = null;
		playlistsFailed = false;
		focusFirst();
		try {
			playlists = (await getPersonalPlaylists()).filter(
				(list) => list.playlistId !== item.entry?.listId
			);
		} catch {
			playlistsFailed = true;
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

	let saving = false;
	async function saveTo(list: PlaylistPage) {
		if (saving) return;
		saving = true;
		try {
			await refreshPersonalPlaylists();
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

	function hideVideo() {
		notInterested({ videoId: item.id, channelId: item.channelId, title: item.title });
		showToast($_('tv.videoHidden'));
		close();
	}

	function hideChannel() {
		dontRecommendChannel(item.channelId);
		showToast($_('tv.channelHidden', { name: item.channel }));
		close();
	}

	function why() {
		const reason = reasonText(item.reason ?? 'explore');
		showToast($_(reason.key, { topic: reason.value ?? '', title: reason.value ?? '' }));
		close();
	}

	function setPriority(kind: 'more' | 'less') {
		const next = priorityOf(get(feedProfileStore), item.channelId) === kind ? 'normal' : kind;
		prioritise(item.channelId, next);
		showToast(
			$_(kind === 'more' ? 'newUi.home.moreOften' : 'newUi.home.lessOften', { name: item.channel })
		);
		close();
	}

	async function unsubscribe() {
		try {
			await deleteUnsubscribe(item.id);
			unsubscribed.set({ id: item.id, name: item.title });
			showToast($_('tv.unsubscribedFrom', { name: item.title }));
		} catch {
			showToast($_('tv.loadFailed'));
		}
		close();
	}

	async function removeFromList() {
		const entry = item.entry;
		if (!entry) return;
		try {
			await removePlaylistVideo(entry.listId, entry.indexId);
			if (entry.liked)
				likedIds.update((ids) => new Set([...ids].filter((liked) => liked !== item.id)));
			removedFromList.set({ listId: entry.listId, indexId: entry.indexId });
		} catch {
			showToast($_('tv.loadFailed'));
		}
		close();
	}

	async function removeFromHistory() {
		try {
			await deleteWatchHistoryItem(item.id);
			removedHistory.set({ id: item.id });
		} catch {
			showToast($_('tv.loadFailed'));
		}
		close();
	}

	onMount(() => {
		focusFirst();
		return registerBack(() => {
			if (step !== 'actions') {
				step = 'actions';
				focusFirst();
			} else close();
			return true;
		});
	});
</script>

<div class="tv-cardmenu" data-tv-modal bind:this={root}>
	<div class="tv-menu-title">{step === 'save' ? $_('tv.addToPlaylist') : $_('tv.actions')}</div>
	<div class="tv-cardmenu-sub">{item.title}</div>
	{#if step === 'actions'}
		<button
			class="tv-menu-row"
			onclick={() => {
				// `item` is empty once the menu is closed.
				const chosen = item;
				close();
				cardMenuOpener.element?.focus({ preventScroll: true });
				openItem(chosen);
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
			{#if !item.entry?.watchLater}
				<button class="tv-menu-row" onclick={() => void saveLater()}>
					<span>{$_('tv.watchLater')}</span>
				</button>
			{/if}
			<button class="tv-menu-row" onclick={() => void openSave()}>
				<span>{$_('tv.addToPlaylist')}</span>
			</button>
		{/if}
		{#if isVideo && item.channelId}
			<button
				class="tv-menu-row"
				onclick={() => {
					const { channelId, channel } = item;
					close();
					cardMenuOpener.element?.focus({ preventScroll: true });
					push({ kind: 'channel', id: channelId, name: channel });
				}}
			>
				<span>{$_('newUi.openChannel')}</span>
			</button>
		{/if}
		{#if item.home && isVideo}
			<button class="tv-menu-row" onclick={why}>
				<span>{$_('tv.why')}</span>
			</button>
			<button class="tv-menu-row" onclick={hideVideo}>
				<span>{$_('tv.hideVideo')}</span>
			</button>
			{#if item.channelId}
				<button class="tv-menu-row" onclick={hideChannel}>
					<span>{$_('tv.hideChannel')}</span>
				</button>
				<button class="tv-menu-row" onclick={() => setPriority('more')}>
					<span>{$_('tv.priorityMore')}</span>
				</button>
				<button class="tv-menu-row" onclick={() => setPriority('less')}>
					<span>{$_('tv.priorityLess')}</span>
				</button>
			{/if}
		{/if}
		{#if item.subscribed}
			<button
				class="tv-menu-row"
				onclick={() => {
					step = 'unsubscribe';
					focusFirst();
				}}
			>
				<span>{$_('tv.unsubscribe')}</span>
			</button>
		{/if}
		{#if item.entry}
			<button class="tv-menu-row" onclick={() => void removeFromList()}>
				<span>{$_('newUi.remove')}</span>
			</button>
		{/if}
		{#if inHistory}
			<button class="tv-menu-row" onclick={() => void removeFromHistory()}>
				<span>{$_('newUi.remove')}</span>
			</button>
		{/if}
	{:else if step === 'unsubscribe'}
		<div class="tv-menu-note">{$_('tv.unsubscribeFrom', { name: item.title })}</div>
		<button class="tv-menu-row" onclick={() => void unsubscribe()}>
			<span>{$_('tv.unsubscribe')}</span>
		</button>
		<button
			class="tv-menu-row"
			onclick={() => {
				step = 'actions';
				focusFirst();
			}}
		>
			<span>{$_('tv.cancel')}</span>
		</button>
	{:else if playlistsFailed}
		<div class="tv-menu-note">{$_('tv.loadFailed')}</div>
		<button class="tv-menu-row" onclick={() => void openSave()}>
			<span>{$_('newUi.retry')}</span>
		</button>
	{:else if playlists === null}
		<div class="tv-menu-note"><span class="tv-spinner"></span></div>
	{:else if playlists.length === 0}
		<div class="tv-menu-note">{$_('player.noPlaylists')}</div>
	{:else}
		<div class="tv-vframe tv-menu-frame">
			<div class="tv-vbody">
				{#each playlists as list (list.playlistId)}
					<button class="tv-menu-row" onclick={() => void saveTo(list)}>
						<span>{list.title}</span>
					</button>
				{/each}
			</div>
		</div>
	{/if}
</div>
