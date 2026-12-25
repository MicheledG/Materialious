<script lang="ts">
	import { get } from 'svelte/store';
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { getSearch } from '#lib/api/index';
	import { useEngineFallback } from '#lib/api/misc';
	import type { SearchOptions, SearchResults } from '#lib/api/model';
	import { isYTBackend } from '#lib/backend';
	import { excludeDuplicateFeeds } from '#lib/feed';
	import { searchParamsWith } from '#lib/searchParams';
	import { searchCacheStore } from '#lib/store';
	import { _ } from '#lib/i18n/index';
	import { Skeleton } from '#lib/newui/ui/skeleton/index.js';
	import * as Select from '#lib/newui/ui/select/index.js';
	import * as ToggleGroup from '#lib/newui/ui/toggle-group/index.js';
	import ItemGrid from '#lib/newui/ItemGrid.svelte';
	import Infinite from '#lib/newui/Infinite.svelte';
	import LoadError from '#lib/newui/LoadError.svelte';
	import type { InfiniteEvent } from 'svelte-infinite-loading';

	let { data }: { data: { slug: string; searchStoreId: string; options: SearchOptions } } =
		$props();

	/** The results as cached: how far they were read travels with them. */
	type Cached = SearchResults & { page?: number };

	const storeId = $derived(data.searchStoreId);
	const searchOptions = $derived(data.options);
	let failed = $state(false);

	async function loadFirst() {
		const id = storeId;
		failed = false;
		try {
			const found = await getSearch(data.slug, { ...searchOptions });
			// A late answer for filters since changed would push the current results out.
			if (id === storeId) searchCacheStore.set({ [id]: found });
		} catch {
			if (id === storeId) failed = true;
		}
	}

	$effect(() => {
		const id = storeId;
		untrack(() => {
			failed = false;
			if (!get(searchCacheStore)[id]) void loadFirst();
		});
	});

	const types = ['all', 'video', 'playlist', 'channel'] as const;
	const typeLabels = {
		all: 'videoTabs.all',
		video: 'videoTabs.videos',
		playlist: 'videoTabs.playlists',
		channel: 'videoTabs.channels'
	};

	const filters = [
		{
			key: 'date',
			title: 'filters.uploadDate',
			options: ['today', 'week', 'month', 'year']
		},
		{ key: 'duration', title: 'filters.duration', options: ['short', 'medium', 'long'] },
		{
			key: 'sort_by',
			title: 'filters.sortBy',
			options: ['relevance', 'rating', 'upload_date', 'view_count']
		},
		{
			key: 'features',
			title: 'filters.features',
			options: [
				'hd',
				'subtitles',
				'creative_commons',
				'3d',
				'live',
				'purchased',
				'4k',
				'360',
				'location',
				'hdr',
				'vr180'
			]
		}
	] as const;

	// YouTube itself only orders by relevance or by popularity.
	const youtubeSource = isYTBackend() || useEngineFallback('Search');
	const shownFilters = filters.map((filter) =>
		filter.key === 'sort_by' && youtubeSource
			? { ...filter, options: ['relevance', 'view_count'] as const }
			: filter
	);

	const placeholders = Array.from({ length: 12 }, (_, index) => index);
	const refinable = $derived(['all', 'video', undefined].includes(searchOptions.type));
	const results = $derived($searchCacheStore[storeId]);

	function setOption(key: keyof SearchOptions, value: string) {
		const query = searchParamsWith(new URLSearchParams(page.url.search), key, value);
		return goto(query || page.url.pathname, { replace: true, reset: false });
	}

	async function loadMore(event: InfiniteEvent) {
		const id = storeId;
		const current = get(searchCacheStore)[id] as Cached | undefined;
		if (!current) return;

		let more: SearchResults;
		let nextPage = current.page ?? 1;
		try {
			if (current.getContinuation) {
				more = await current.getContinuation();
			} else {
				nextPage++;
				more = await getSearch(data.slug, { ...searchOptions, page: nextPage.toString() });
			}
		} catch {
			// No network: what is shown stays, and the list stops asking.
			event.detail.complete();
			return;
		}
		if (id !== storeId) return;

		const fresh = excludeDuplicateFeeds(current, more).slice(0, -current.length || undefined);
		if (fresh.length === 0) {
			event.detail.complete();
			return;
		}
		const next = [...current, ...fresh] as Cached;
		next.page = nextPage;
		next.getContinuation = current.getContinuation && more.getContinuation;
		searchCacheStore.set({ [id]: next });
		if (current.getContinuation && !more.getContinuation) event.detail.complete();
		else event.detail.loaded();
	}
</script>

<div data-slot="search" class="flex flex-col gap-4 p-4">
	<ItemGrid items={results ?? []} layout="list" loading={!results}>
		{#snippet toolbar()}
			<ToggleGroup.Root
				type="single"
				variant="outline"
				spacing={2}
				value={searchOptions.type ?? 'all'}
				onValueChange={(value) => value && setOption('type', value)}
			>
				{#each types as type (type)}
					<ToggleGroup.Item value={type}>{$_(typeLabels[type])}</ToggleGroup.Item>
				{/each}
			</ToggleGroup.Root>
			{#each shownFilters as filter (filter.key)}
				{@const current = searchOptions[filter.key] ?? ''}
				<Select.Root
					type="single"
					value={current}
					disabled={!refinable}
					onValueChange={(value) => setOption(filter.key, value)}
				>
					<Select.Trigger size="sm" class="w-auto" aria-label={$_(filter.title)}>
						{current ? $_(`newUi.filter.${current}`) : $_(filter.title)}
					</Select.Trigger>
					<Select.Content>
						{#if filter.key !== 'sort_by'}
							<Select.Item value="" label={$_('newUi.filter.any')}
								>{$_('newUi.filter.any')}</Select.Item
							>
						{/if}
						{#each filter.options as option (option)}
							<Select.Item value={option} label={$_(`newUi.filter.${option}`)}>
								{$_(`newUi.filter.${option}`)}
							</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			{/each}
		{/snippet}
	</ItemGrid>

	{#if failed && !results}
		<LoadError onretry={() => void loadFirst()} />
	{:else if !results}
		<div class="mx-auto flex w-full max-w-5xl flex-col gap-4">
			{#each placeholders as placeholder (placeholder)}
				<Skeleton class="aspect-video w-full sm:h-40 sm:w-72" />
			{/each}
		</div>
	{/if}
	<!-- A new list starts a new loader: one that reached an end never asks again. -->
	{#if results}
		{#key storeId}
			<Infinite onload={loadMore} />
		{/key}
	{/if}
</div>
