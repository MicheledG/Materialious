<script lang="ts">
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import type { InfiniteEvent } from 'svelte-infinite-loading';
	import { deleteWatchHistory, deleteWatchHistoryItem, getWatchHistory } from '#lib/api/index';
	import type { VideoWatchHistory } from '#lib/api/model';
	import { _ } from '#lib/i18n/index';
	import { Button } from '#lib/newui/ui/button/index.js';
	import Infinite from '#lib/newui/Infinite.svelte';
	import ItemGrid from '#lib/newui/ItemGrid.svelte';

	let { data }: { data: { videos: VideoWatchHistory[] } } = $props();

	let videos = $derived<VideoWatchHistory[]>(data.videos);

	// The server counts pages from 0 and the first one is loaded without a number.
	let currentPage = 0;
	async function loadMore(event: InfiniteEvent) {
		currentPage++;
		const history = await getWatchHistory({ page: currentPage });
		if (history.length === 0) {
			event.detail.complete();
		} else {
			videos = [...videos, ...history];
			event.detail.loaded();
		}
	}

	async function deleteAll() {
		await deleteWatchHistory();
		videos = [];
	}

	async function removeSelected(items: unknown[]) {
		const ids = items.flatMap((item) =>
			item && typeof item === 'object' && 'videoId' in item ? [item.videoId as string] : []
		);
		for (const id of ids) await deleteWatchHistoryItem(id);
		videos = videos.filter((video) => !ids.includes(video.videoId));
	}
</script>

<div data-slot="history" class="flex flex-col gap-4 p-4">
	<ItemGrid items={videos} onRemove={removeSelected}>
		{#snippet actions()}
			{#if videos.length > 0}
				<Button variant="outline" onclick={deleteAll}>
					<Trash2 />
					<span class="hidden sm:inline">{$_('deleteAllHistory')}</span>
				</Button>
			{/if}
		{/snippet}
	</ItemGrid>
	<Infinite onload={loadMore} />
</div>
