<script lang="ts">
	import { onMount } from 'svelte';
	import { getPersonalPlaylists, removePlaylistVideo } from '#lib/api/index';
	import { addToast } from '#lib/components/Toast.svelte';
	import type { PlaylistPageVideo } from '#lib/api/model';
	import { isItemFiltered } from '#lib/filtering/index';
	import { _ } from '#lib/i18n/index';
	import { findLiked } from '#lib/likedList';
	import { loadEntirePlaylist } from '#lib/playlist';
	import { playlistCacheStore } from '#lib/store';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';
	import { findWatchLater } from '#lib/watchLaterList';
	import ItemGrid from '#lib/newui/ItemGrid.svelte';
	import LoadError from '#lib/newui/LoadError.svelte';

	let { which }: { which: 'watchLater' | 'liked' } = $props();

	let listId = $state('');
	let videos = $state<PlaylistPageVideo[]>([]);
	let status = $state<'loading' | 'ready' | 'empty' | 'error'>('loading');

	function show(all: PlaylistPageVideo[]) {
		videos = all.filter((video) => !isItemFiltered(video));
		status = videos.length ? 'ready' : 'empty';
	}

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
			// What is known shows at once; another device may have changed it since.
			const known = $playlistCacheStore[found.playlistId];
			if (known) show(known.videos);
			show((await loadEntirePlaylist(found.playlistId, true)).videos);
		} catch {
			if (status === 'loading') status = 'error';
		}
	}

	onMount(() => void load());

	async function removeSelected(items: unknown[]) {
		const ids = items.flatMap((item) =>
			item && typeof item === 'object' && 'videoId' in item ? [item.videoId as string] : []
		);
		const removed: string[] = [];
		try {
			for (const video of videos.filter((entry) => ids.includes(entry.videoId))) {
				await removePlaylistVideo(listId, video.indexId);
				removed.push(video.videoId);
			}
		} catch {
			addToast({ data: { text: $_('newUi.deleteFailed'), icon: 'error' } });
		}
		videos = videos.filter((video) => !removed.includes(video.videoId));
		if (!videos.length) status = 'empty';
	}
</script>

{#if status === 'loading'}
	<div class="flex justify-center py-8"><Spinner /></div>
{:else if status === 'ready'}
	<ItemGrid items={videos} onRemove={removeSelected} />
{:else if status === 'error'}
	<LoadError onretry={() => void load()} />
{:else}
	<p class="text-muted-foreground py-8 text-center text-sm">{$_('tv.nothingYet')}</p>
{/if}
