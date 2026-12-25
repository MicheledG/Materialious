<script lang="ts">
	import Search from '@lucide/svelte/icons/search';
	import X from '@lucide/svelte/icons/x';
	import type { InfiniteEvent } from 'svelte-infinite-loading';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { getChannelContent, searchChannelContent } from '#lib/api/index';
	import type {
		ChannelContent,
		ChannelContentTypes,
		ChannelSortBy,
		PlaylistPage,
		Video
	} from '#lib/api/model';
	import { isYTBackend } from '#lib/backend';
	import { proxyGoogleImage } from '#lib/images';
	import { _ } from '#lib/i18n/index';
	import { cleanNumber } from '#lib/numbers';
	import { channelCacheStore } from '#lib/store';
	import { localDb } from '#lib/dexie';
	import { readChannelTabSnapshot, saveChannelTabSnapshot } from '#lib/feed/channelTabSnapshot';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import { Skeleton } from '#lib/newui/ui/skeleton/index.js';
	import * as Tabs from '#lib/newui/ui/tabs/index.js';
	import * as ToggleGroup from '#lib/newui/ui/toggle-group/index.js';
	import ChannelAvatar from '#lib/newui/ChannelAvatar.svelte';
	import Infinite from '#lib/newui/Infinite.svelte';
	import ItemGrid from '#lib/newui/ItemGrid.svelte';
	import LoadError from '#lib/newui/LoadError.svelte';
	import ShareMenu from '#lib/newui/ShareMenu.svelte';
	import { markChannelSeen } from '#lib/newui/uploadsSeen';
	import SubscribeButton from '#lib/newui/SubscribeButton.svelte';

	let { data }: { data: { streamed?: { details?: Promise<unknown> } } } = $props();

	type Tab = ChannelContentTypes | 'about';

	let failed = $state(false);
	$effect(() => {
		failed = false;
		data.streamed?.details?.catch(() => (failed = true));
	});

	let tab = $state<Tab>('videos');
	let sortBy = $state<ChannelSortBy>('newest');
	const sortOptions: ChannelSortBy[] = ['newest', 'popular', 'oldest'];

	let showSearch = $state(false);
	let searchText = $state('');
	let searchTimer: ReturnType<typeof setTimeout> | undefined;
	let displayContent = $state<ChannelContent | undefined>(undefined);

	const placeholders = Array.from({ length: 12 }, (_, index) => index);
	const slug = $derived(page.params.slug as string);
	const cached = $derived($channelCacheStore[slug]);
	const channel = $derived(cached?.channel);

	// Opening the page counts as seeing what the channel uploaded so far.
	$effect(() => {
		markChannelSeen(slug);
	});

	$effect(() => {
		if (cached) displayContent = cached.displayContent.videos;
	});

	const tabs = $derived(
		[
			{ id: 'videos', label: $_('videoTabs.videos') },
			{ id: 'shorts', label: $_('videoTabs.shorts') },
			{ id: 'streams', label: $_('newUi.chips.live') },
			{ id: 'playlists', label: $_('videoTabs.playlists') }
		].filter((entry) => channel?.tabs.includes(entry.id))
	);

	const items = $derived(
		displayContent
			? 'videos' in displayContent
				? displayContent.videos
				: displayContent.playlists
			: undefined
	);

	function onSearch() {
		clearTimeout(searchTimer);
		if (searchText.trim() === '') {
			displayContent = cached.displayContent.videos;
			return;
		}
		searchTimer = setTimeout(async () => {
			displayContent = { videos: await searchChannelContent(slug, searchText) };
		}, 200);
	}

	function closeSearch() {
		clearTimeout(searchTimer);
		searchText = '';
		showSearch = false;
		displayContent = cached.displayContent.videos;
	}

	// With no network a tab shows the first page this account saw there, when there is one; a sort
	// that cannot load leaves the page as it was.
	async function changeTab(next: string) {
		const previous = { tab, displayContent };
		tab = next as Tab;
		if (tab === 'about') return;
		displayContent = undefined;
		try {
			const content = await getChannelContent(slug, { type: tab, sortBy });
			// The page's own copy is a reactive proxy, which the database cannot store.
			if (tab !== 'videos' && sortBy === 'newest' && window.indexedDB)
				void saveChannelTabSnapshot(localDb.feedSnapshots, slug, tab, content);
			displayContent = content;
		} catch {
			const saved =
				tab !== 'videos' && sortBy === 'newest' && window.indexedDB
					? await readChannelTabSnapshot<Video, PlaylistPage>(localDb.feedSnapshots, slug, tab)
					: null;
			if (saved) displayContent = saved as ChannelContent;
			else ({ tab, displayContent } = previous);
		}
	}

	async function changeSort(next: ChannelSortBy) {
		const previous = sortBy;
		sortBy = next;
		try {
			displayContent = await getChannelContent(slug, { type: tab as ChannelContentTypes, sortBy });
		} catch {
			sortBy = previous;
		}
	}

	async function loadMore(event: InfiniteEvent) {
		try {
			await loadNext(event);
		} catch {
			// No network: the videos already shown stay, and the end of the list stops asking.
			event.detail.complete();
		}
	}

	async function loadNext(event: InfiniteEvent) {
		if (!displayContent || tab === 'about') return;
		// Another tab, sort or search may replace the list while this page is on its way.
		const list = displayContent;

		let completed: boolean;
		let more: ChannelContent;
		if (list.getContinuation) {
			more = await list.getContinuation();
			list.getContinuation = more.getContinuation;
			completed = more.getContinuation === undefined;
		} else {
			if (typeof list.continuation === 'undefined') {
				event.detail.complete();
				return;
			}
			more = await getChannelContent(slug, {
				type: tab,
				continuation: list.continuation,
				sortBy
			});
			completed = list.continuation === more.continuation;
			list.continuation = more.continuation;
		}

		if (list !== displayContent) return;

		if ('videos' in more && 'videos' in displayContent) {
			displayContent.videos = [...displayContent.videos, ...more.videos];
		} else if ('playlists' in more && 'playlists' in displayContent) {
			displayContent.playlists = [...displayContent.playlists, ...more.playlists];
		}
		if (completed) event.detail.complete();
		else event.detail.loaded();
	}

	const banner = $derived(proxyGoogleImage(channel?.authorBanners?.[0]?.url ?? ''));
	let bannerFailed = $state('');
</script>

<div data-slot="channel" class="flex flex-col gap-4 p-4">
	{#if channel}
		{#if banner && banner !== bannerFailed}
			<img
				src={banner}
				alt=""
				class="h-24 w-full rounded-lg object-cover sm:h-36"
				onerror={() => (bannerFailed = banner)}
			/>
		{/if}
		<div class="flex flex-wrap items-center gap-4">
			<ChannelAvatar
				label={channel.author}
				thumbnails={channel.authorThumbnails}
				size="lg"
				class="size-16 sm:size-20"
			/>
			<div class="flex min-w-0 flex-1 basis-40 flex-col gap-1">
				<h1 class="text-2xl font-semibold">{channel.author}</h1>
				<p class="text-muted-foreground text-sm">
					{cleanNumber(channel.subCount)}
					{$_('subscribers')}
				</p>
			</div>
			<div class="flex flex-wrap items-center gap-2">
				<SubscribeButton authorId={slug} bell />
				<ShareMenu
					iconOnly
					shares={[
						{ type: 'materialious', path: resolve('/(app)/channel/[slug]', { slug }) },
						{ type: 'youtube', path: `/channel/${slug}` },
						{ type: 'invidious', path: `/channel/${slug}` },
						{ type: 'invidious redirect', path: `/channel/${slug}` }
					]}
				/>
			</div>
		</div>

		<Tabs.Root value={tab} onValueChange={changeTab}>
			<Tabs.List variant="line" class="w-full justify-start overflow-x-auto">
				{#each tabs as entry (entry.id)}
					<Tabs.Trigger value={entry.id} class="flex-none px-3">{entry.label}</Tabs.Trigger>
				{/each}
				<Tabs.Trigger value="about" class="flex-none px-3">{$_('newUi.about')}</Tabs.Trigger>
			</Tabs.List>
		</Tabs.Root>

		{#if tab === 'about'}
			<div class="flex max-w-3xl flex-col gap-4 text-sm">
				{#if channel.description}
					<p class="whitespace-pre-line">{channel.description}</p>
				{/if}
				<dl class="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
					<dt class="text-muted-foreground capitalize">{$_('subscribers')}</dt>
					<dd>{cleanNumber(channel.subCount)}</dd>
					{#if channel.totalViews}
						<dt class="text-muted-foreground capitalize">{$_('views')}</dt>
						<dd>{cleanNumber(channel.totalViews)}</dd>
					{/if}
					{#if channel.joined}
						<dt class="text-muted-foreground">{$_('newUi.joined')}</dt>
						<dd>{new Date(channel.joined * 1000).toLocaleDateString()}</dd>
					{/if}
				</dl>
			</div>
		{:else}
			{#if items}
				<ItemGrid {items}>
					{#snippet toolbar()}
						{#if tab !== 'playlists'}
							<ToggleGroup.Root
								type="single"
								variant="outline"
								spacing={2}
								value={sortBy}
								onValueChange={(value) => value && changeSort(value as ChannelSortBy)}
							>
								{#each sortOptions as option (option)}
									<ToggleGroup.Item value={option}>{$_(option)}</ToggleGroup.Item>
								{/each}
							</ToggleGroup.Root>
						{/if}
					{/snippet}
					{#snippet actions()}
						{#if !isYTBackend() && tab === 'videos'}
							{#if showSearch}
								<div class="flex items-center gap-1">
									<Input
										bind:value={searchText}
										oninput={onSearch}
										placeholder={$_('searchPlaceholder')}
										class="w-40 sm:w-56"
									/>
									<Button
										variant="ghost"
										size="icon"
										aria-label={$_('cancel')}
										onclick={closeSearch}
									>
										<X />
									</Button>
								</div>
							{:else}
								<Button
									variant="outline"
									size="icon"
									aria-label={$_('newUi.search')}
									onclick={() => (showSearch = true)}
								>
									<Search />
								</Button>
							{/if}
						{/if}
					{/snippet}
				</ItemGrid>
			{:else}
				<div
					class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6"
				>
					{#each placeholders as placeholder (placeholder)}
						<Skeleton class="aspect-video w-full" />
					{/each}
				</div>
			{/if}
			<!-- A new list starts a new loader: one that reached an end never asks again. -->
			{#if displayContent}
				{#key displayContent}
					<Infinite onload={loadMore} />
				{/key}
			{/if}
		{/if}
	{:else if failed}
		<LoadError />
	{:else}
		<div class="flex items-center gap-4">
			<Skeleton class="size-20 rounded-full" />
			<Skeleton class="h-8 w-48" />
		</div>
	{/if}
</div>
