<script lang="ts">
	import { newInterfaceActive } from '#lib/newui/state';
	import Lazy from '#lib/newui/Lazy.svelte';
	import ItemsList from '#lib/components/layout/ItemsList.svelte';
	import InfiniteLoading, { type InfiniteEvent } from '#lib/components/InfiniteLoading.svelte';
	import { _ } from '#lib/i18n/index';
	import { deleteWatchHistory, getWatchHistory } from '#lib/api/index';
	import type { VideoWatchHistory } from '#lib/api/model';

	let { data } = $props();
	let multipleActions = $state(false);

	// The server counts pages from 0 and the first one is loaded without a number.
	let currentPage = 0;
	async function loadMore(event: InfiniteEvent) {
		let history: VideoWatchHistory[];
		try {
			history = await getWatchHistory({ page: currentPage + 1 });
		} catch {
			event.detail.error();
			return;
		}
		currentPage++;
		if (history.length === 0) {
			event.detail.complete();
		} else {
			data.videos = [...data.videos, ...history];
			event.detail.loaded();
		}
	}

	async function deleteHistory() {
		await deleteWatchHistory();
		data.videos = [];
	}

	const loadNew = import.meta.env.TIZEN_BUILD
		? undefined
		: () => import('#lib/newui/pages/History.svelte');
</script>

{#if $newInterfaceActive}
	<Lazy load={loadNew} {data} />
{:else}
	{#if data.videos.length > 0}
		<nav class="right-align history-actions">
			<button
				class="surface-container-highest"
				aria-label="Bulk actions"
				aria-pressed={multipleActions}
				onclick={() => (multipleActions = !multipleActions)}
			>
				<i>checklist</i><span class="m l">Bulk actions</span>
			</button>
			<button onclick={deleteHistory} class="button surface-container-highest">
				<i>clear_all</i>
				<span>{$_('deleteAllHistory')}</span>
			</button>
		</nav>
		<div class="space"></div>
	{/if}

	<ItemsList items={data.videos} bind:multipleActions showActionButton={false} />
	<InfiniteLoading on:infinite={loadMore} />
{/if}

<style>
	.history-actions {
		gap: 0.75rem;
		flex-wrap: wrap;
	}
</style>
