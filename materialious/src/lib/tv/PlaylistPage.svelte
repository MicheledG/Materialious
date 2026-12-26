<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { isItemFiltered } from '#lib/filtering/index';
	import { loadEntirePlaylist } from '#lib/playlist';
	import Grid from './Grid.svelte';
	import { onReturnAfterAway } from '#lib/returnAfterAway';
	import Status from './Status.svelte';
	import { toItem, type TvItem } from './items';
	import { openVideo, removedFromList } from './nav';
	import { focusCardAt, keepingFocus } from './scroll';
	import { LIKED, WATCH_LATER } from './lists';
	import { expirePersonalPlaylists, getPersonalPlaylists } from '#lib/api/index';
	import { invidiousAuthStore, rawMasterKeyStore } from '#lib/store';
	import { get } from 'svelte/store';

	let { id, title = '' }: { id: string; title?: string } = $props();

	let items = $state<TvItem[]>([]);
	let name = $state('');
	let status = $state<'loading' | 'ready' | 'error' | 'empty'>('loading');

	// Only the viewer's own lists can have entries taken out.
	async function isOwn(): Promise<boolean> {
		if (!get(rawMasterKeyStore) && !get(invidiousAuthStore)) return false;
		try {
			return (await getPersonalPlaylists()).some((list) => list.playlistId === id);
		} catch {
			return false;
		}
	}

	async function load(quiet = false) {
		if (!quiet) status = 'loading';
		const gone = $removedFromList;
		try {
			const own = await isOwn();
			const playlist = await loadEntirePlaylist(id, own);
			// Read before a card was removed here: it would bring the card back.
			if (quiet && gone !== $removedFromList) return;
			name = playlist.info?.title ?? title;
			const next = playlist.videos
				.filter((video) => !isItemFiltered(video))
				.map((video) => {
					const item = toItem(video);
					if (item && own)
						item.entry = {
							listId: id,
							indexId: video.indexId,
							watchLater: WATCH_LATER(id, name),
							liked: LIKED(id, name)
						};
					return item;
				})
				.filter((entry): entry is TvItem => !!entry);
			await keepingFocus(() => {
				items = next;
				status = items.length ? 'ready' : 'empty';
			});
		} catch {
			// A quiet reload that fails leaves the list on screen.
			if (!quiet) status = 'error';
		}
	}

	onMount(() => {
		void load();
		return onReturnAfterAway(() => {
			expirePersonalPlaylists();
			void load(true);
		});
	});

	$effect(() => {
		const gone = $removedFromList;
		if (!gone || gone.listId !== id) return;
		untrack(() => {
			const at = items.findIndex((item) => item.entry?.indexId === gone.indexId);
			if (at < 0) return;
			items = items.filter((item) => item.entry?.indexId !== gone.indexId);
			if (!items.length) status = 'empty';
			void tick().then(() => focusCardAt(at));
		});
	});
</script>

<div class="tv-page">
	<div class="tv-page-title">{name || title}</div>
	{#if status === 'ready'}
		<div class="tv-actions tv-actions-top">
			<button class="tv-button" onclick={() => openVideo(items[0].id, id)}
				>{$_('tv.playAll')}</button
			>
		</div>
		<Grid {items} onselect={(item) => openVideo(item.id, id)} />
	{:else}
		<Status state={status} empty={$_('tv.nothingYet')} onretry={() => load()} />
	{/if}
</div>
