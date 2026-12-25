<script lang="ts">
	import Search from '@lucide/svelte/icons/search';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import type { InfiniteEvent } from 'svelte-infinite-loading';
	import { deleteWatchHistory, deleteWatchHistoryItem, getWatchHistory } from '#lib/api/index';
	import { addToast } from '#lib/components/Toast.svelte';
	import * as AlertDialog from '#lib/newui/ui/alert-dialog/index.js';
	import type { VideoWatchHistory } from '#lib/api/model';
	import { filterHistory } from '#lib/historySearch';
	import { _, locale } from '#lib/i18n/index';
	import type { FeedItem } from '#lib/feed';
	import { MediaQuery } from 'svelte/reactivity';
	import { dayLabel } from '#lib/dayLabel';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';
	import Infinite from '#lib/newui/Infinite.svelte';
	import ItemGrid from '#lib/newui/ItemGrid.svelte';

	let { data }: { data: { videos: VideoWatchHistory[] } } = $props();

	const MAX_SEARCH_PAGES = 40;
	const PAGE_SIZE = 100;
	let videos = $derived<VideoWatchHistory[]>(data.videos);

	// A phone lists the history in short rows under the day each video was watched.
	const compact = new MediaQuery('max-width: 39.99rem');
	const day = (item: FeedItem) =>
		'watched' in item ? dayLabel(new Date(item.watched as Date), $locale ?? undefined) : '';

	// Searches what is loaded: the title or the channel.
	let query = $state('');
	const shown = $derived(filterHistory(videos, query));

	// The server counts pages from 0 and the first one is loaded without a number.
	let currentPage = 0;
	let exhausted = $state(false);
	let fetching: Promise<boolean> | undefined;

	/** Loads one more page; false when there is nothing more. */
	function nextPage(): Promise<boolean> {
		fetching ??= (async () => {
			const history = await getWatchHistory({ page: currentPage + 1 });
			currentPage++;
			if (history.length === 0) {
				exhausted = true;
				return false;
			}
			const known = new Set(videos.map((video) => video.videoId));
			videos = [...videos, ...history.filter((video) => !known.has(video.videoId))];
			return true;
		})().finally(() => (fetching = undefined));
		return fetching;
	}

	async function loadMore(event: InfiniteEvent) {
		if (await nextPage()) event.detail.loaded();
		else event.detail.complete();
	}

	// A search reads on through the whole history, not only the pages already on screen.
	let searching = $state(false);
	$effect(() => {
		const needle = query.trim();
		if (!needle || exhausted) return;
		const timer = setTimeout(async () => {
			searching = true;
			try {
				for (
					let pages = 0;
					pages < MAX_SEARCH_PAGES && !exhausted && query.trim() === needle;
					pages++
				)
					if (!(await nextPage())) break;
			} catch {
				// What is loaded is still searched.
			}
			searching = false;
		}, 300);
		return () => clearTimeout(timer);
	});

	let confirmingDelete = $state(false);

	async function deleteAll() {
		try {
			await deleteWatchHistory();
			videos = [];
		} catch {
			addToast({ data: { text: $_('newUi.deleteFailed'), icon: 'error' } });
		}
	}

	async function removeSelected(items: unknown[]) {
		const ids = items.flatMap((item) =>
			item && typeof item === 'object' && 'videoId' in item ? [item.videoId as string] : []
		);
		const removed: string[] = [];
		try {
			for (const id of ids) {
				await deleteWatchHistoryItem(id);
				removed.push(id);
			}
		} catch {
			addToast({ data: { text: $_('newUi.deleteFailed'), icon: 'error' } });
		}
		videos = videos.filter((video) => !removed.includes(video.videoId));
		// The server's pages moved up by what was taken out: the next one starts in what is shown.
		currentPage = Math.floor(videos.length / PAGE_SIZE) - 1;
	}
</script>

<div data-slot="history" class="flex flex-col gap-4 p-4">
	{#if videos.length > 0}
		<div class="relative max-w-md">
			<Search class="text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
			<Input
				type="search"
				class="pl-9"
				placeholder={$_('newUi.searchHistory')}
				aria-label={$_('newUi.searchHistory')}
				bind:value={query}
			/>
		</div>
	{/if}
	{#if searching}<div class="flex justify-center"><Spinner /></div>{/if}
	<ItemGrid
		items={shown}
		onRemove={removeSelected}
		compact={compact.current}
		heading={compact.current ? day : undefined}
	>
		{#snippet actions()}
			{#if videos.length > 0}
				<Button
					variant="outline"
					aria-label={$_('deleteAllHistory')}
					onclick={() => (confirmingDelete = true)}
				>
					<Trash2 />
					<span class="hidden sm:inline">{$_('deleteAllHistory')}</span>
				</Button>
			{/if}
		{/snippet}
	</ItemGrid>
	<Infinite onload={loadMore} />
</div>

<AlertDialog.Root bind:open={confirmingDelete}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{$_('newUi.deleteAllHistoryConfirm')}</AlertDialog.Title>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{$_('cancel')}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={() => void deleteAll()}>
				{$_('deleteAllHistory')}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
