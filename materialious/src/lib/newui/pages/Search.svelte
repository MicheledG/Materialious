<script lang="ts">
	import { getSearch } from '#lib/api/index';
	import type { SearchOptions, SearchResults } from '#lib/api/model';
	import { searchCacheStore } from '#lib/store';
	import { _ } from '#lib/i18n/index';
	import { Skeleton } from '#lib/newui/ui/skeleton/index.js';
	import * as Select from '#lib/newui/ui/select/index.js';
	import * as ToggleGroup from '#lib/newui/ui/toggle-group/index.js';
	import ItemGrid from '#lib/newui/ItemGrid.svelte';
	import Infinite from '#lib/newui/Infinite.svelte';
	import type { InfiniteEvent } from 'svelte-infinite-loading';

	let { data }: { data: { slug: string; searchStoreId: string } } = $props();

	let currentPage = 1;
	let storeId = $derived(data.searchStoreId);

	let searchOptions: SearchOptions = $state({
		type: 'all',
		page: '1',
		sort_by: 'relevance'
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

	const placeholders = Array.from({ length: 12 }, (_, index) => index);
	const refinable = $derived(['all', 'video', undefined].includes(searchOptions.type));
	const results = $derived($searchCacheStore[storeId]);

	async function updateSearch() {
		storeId = JSON.stringify(searchOptions) + data.slug;
		currentPage = 1;
		searchCacheStore.set({ [storeId]: await getSearch(data.slug, searchOptions) });
	}

	function setOption(key: keyof SearchOptions, value: string) {
		const next = { ...searchOptions } as Record<string, string | undefined>;
		if (value) next[key] = value;
		else delete next[key];
		searchOptions = next as SearchOptions;
		return updateSearch();
	}

	async function loadMore(event: InfiniteEvent) {
		let newSearch: SearchResults;
		const current = $searchCacheStore[storeId];

		if (current?.getContinuation) {
			newSearch = await current.getContinuation();
			if (newSearch.getContinuation) current.getContinuation = newSearch.getContinuation;
		} else {
			currentPage++;
			searchOptions = { ...searchOptions, page: currentPage.toString() };
			newSearch = await getSearch(data.slug, searchOptions);
		}

		if (newSearch.length === 0) {
			event.detail.complete();
		} else {
			searchCacheStore.set({ [storeId]: [...(current ?? []), ...newSearch] });
			event.detail.loaded();
		}
	}
</script>

<div data-slot="search" class="flex flex-col gap-4 p-4">
	<ItemGrid items={results ?? []}>
		{#snippet toolbar()}
			<ToggleGroup.Root
				type="single"
				variant="outline"
				spacing={2}
				value={searchOptions.type ?? 'all'}
				onValueChange={(value) => value && setOption('type', value)}
				class="flex-wrap"
			>
				{#each types as type (type)}
					<ToggleGroup.Item value={type}>{$_(typeLabels[type])}</ToggleGroup.Item>
				{/each}
			</ToggleGroup.Root>
			{#each filters as filter (filter.key)}
				{@const current = searchOptions[filter.key] ?? ''}
				<Select.Root
					type="single"
					value={current}
					disabled={!refinable}
					onValueChange={(value) => setOption(filter.key, value)}
				>
					<Select.Trigger size="sm" class="w-auto">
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

	{#if !results}
		<div
			class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6"
		>
			{#each placeholders as placeholder (placeholder)}
				<Skeleton class="aspect-video w-full" />
			{/each}
		</div>
	{/if}
	<Infinite onload={loadMore} />
</div>
