<script lang="ts">
	import Play from '@lucide/svelte/icons/play';
	import Shuffle from '@lucide/svelte/icons/shuffle';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { getPersonalPlaylists, getWatchHistory, removePlaylistVideo } from '#lib/api/index';
	import { isMaterialiousPlaylist } from '#lib/api/backend/playlist';
	import type { VideoWatchHistory } from '#lib/api/model';
	import { _ } from '#lib/i18n/index';
	import { cleanNumber } from '#lib/numbers';
	import { resolveWatchPath } from '#lib/paths';
	import { playlistSettingsStore } from '#lib/store';
	import { unsafeRandomItem } from '#lib/utils';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { ScrollArea } from '#lib/newui/ui/scroll-area/index.js';
	import { Skeleton } from '#lib/newui/ui/skeleton/index.js';
	import AddToPlaylist from '#lib/newui/AddToPlaylist.svelte';
	import ItemGrid from '#lib/newui/ItemGrid.svelte';
	import LoadError from '#lib/newui/LoadError.svelte';
	import ShareMenu from '#lib/newui/ShareMenu.svelte';

	let { data }: { data: { streamed: { details?: Promise<any> } } } = $props();

	let playlist = $state<any>(null);
	let failed = $state(false);
	const slug = $derived(page.params.slug as string);

	$effect(() => {
		failed = false;
		data.streamed.details?.then(
			(result: any) => (playlist = result),
			() => (failed = true)
		);
	});

	// Videos can be taken out of a playlist the viewer owns, in bulk through the Select toggle.
	let owned = $state(false);
	$effect(() => {
		const id = playlist?.info?.playlistId;
		if (!id) return;
		getPersonalPlaylists()
			.then((lists) => (owned = lists.some((list) => list.playlistId === id)))
			.catch(() => (owned = false));
	});

	async function removeSelected(items: unknown[]) {
		const ids = items.flatMap((item) =>
			item && typeof item === 'object' && 'videoId' in item ? [item.videoId as string] : []
		);
		for (const video of playlist.videos.filter((entry: any) => ids.includes(entry.videoId)))
			await removePlaylistVideo(playlist.info.playlistId, video.indexId);
		playlist = {
			...playlist,
			videos: playlist.videos.filter((video: any) => !ids.includes(video.videoId))
		};
	}

	async function playLastWatched() {
		const videoIds = playlist.videos.map((video: any) => video.videoId);
		let lastHistory: VideoWatchHistory[] = [];
		let pageNo = 0;
		while (true) {
			const historyPage = await getWatchHistory({ page: pageNo, videoIds });
			if (historyPage.length === 0 || pageNo > 999) break;
			lastHistory = historyPage;
			pageNo++;
		}
		goto(
			resolveWatchPath(
				lastHistory.length > 0 ? lastHistory[0].videoId : playlist.videos[0].videoId,
				playlist.info.playlistId
			)
		);
	}

	function shuffle() {
		playlistSettingsStore.set({ [playlist.info.playlistId]: { shuffle: true, loop: false } });
		goto(resolveWatchPath(unsafeRandomItem(playlist.videos).videoId, playlist.info.playlistId));
	}
</script>

<div data-slot="playlist" class="flex flex-col gap-4 p-4">
	{#if playlist}
		<div class="flex flex-col gap-2">
			<h1 class="text-2xl font-semibold">{playlist.info.title}</h1>
			<p class="text-muted-foreground text-sm">
				{cleanNumber(playlist.info.viewCount)}
				{$_('views')} · {playlist.info.videoCount}
				{$_('videos')}
			</p>
			{#if playlist.info.description}
				<ScrollArea class="max-h-32 max-w-3xl">
					<p class="text-sm whitespace-pre-line">{playlist.info.description}</p>
				</ScrollArea>
			{/if}
		</div>
		<div class="flex flex-wrap items-center gap-2">
			{#if playlist.videos.length > 0}
				<Button onclick={playLastWatched}><Play />{$_('playlist.playVideos')}</Button>
				<Button variant="secondary" class="h-auto max-w-full whitespace-normal" onclick={shuffle}>
					<Shuffle />{$_('playlist.shuffleVideos')}
				</Button>
				<AddToPlaylist videoIds={playlist.videos.map((video: any) => video.videoId)} />
			{/if}
			{#if !isMaterialiousPlaylist(slug)}
				<ShareMenu
					shares={[
						{ type: 'materialious', path: resolve('/(app)/playlist/[slug]', { slug }) },
						{ type: 'invidious', path: `/playlist?list=${slug}` },
						{ type: 'invidious redirect', path: `/playlist?list=${slug}` },
						{ type: 'youtube', path: `/playlist?list=${slug}` }
					]}
				/>
			{/if}
		</div>
		<ItemGrid
			items={playlist.videos}
			playlistId={playlist.info.playlistId}
			onRemove={owned ? removeSelected : undefined}
		/>
	{:else if failed}
		<LoadError />
	{:else}
		<Skeleton class="h-8 w-64" />
		<Skeleton class="h-4 w-40" />
	{/if}
</div>
