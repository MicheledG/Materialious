<script lang="ts">
	import { onMount } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { getPersonalPlaylists } from '#lib/api/index';
	import { isItemFiltered } from '#lib/filtering/index';
	import { loadEntirePlaylist } from '#lib/playlist';
	import Grid from './Grid.svelte';
	import Status from './Status.svelte';
	import { toItem, type TvItem } from './items';
	import { openVideo } from './nav';
	import { findLiked } from '#lib/likedList';
	import { findWatchLater } from '#lib/watchLaterList';

	let { which }: { which: 'watchLater' | 'liked' } = $props();

	let items = $state<TvItem[]>([]);
	let listId = $state('');
	let status = $state<'loading' | 'ready' | 'error' | 'empty'>('loading');

	async function load() {
		status = 'loading';
		try {
			const lists = await getPersonalPlaylists();
			const found = which === 'watchLater' ? findWatchLater(lists) : findLiked(lists);
			if (!found) {
				status = 'empty';
				return;
			}
			listId = found.playlistId;
			const playlist = await loadEntirePlaylist(found.playlistId);
			items = playlist.videos
				.filter((video) => !isItemFiltered(video))
				.map((video) => toItem(video))
				.filter((entry): entry is TvItem => !!entry);
			status = items.length ? 'ready' : 'empty';
		} catch {
			status = 'error';
		}
	}

	onMount(() => void load());
</script>

<div class="tv-page tv-page-embedded">
	{#if status === 'ready'}
		<Grid {items} onselect={(item) => openVideo(item.id, listId)} />
	{:else}
		<Status state={status} empty={$_('tv.nothingYet')} onretry={load} />
	{/if}
</div>
