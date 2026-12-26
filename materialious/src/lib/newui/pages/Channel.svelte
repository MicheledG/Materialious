<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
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
	import { joined, nextChannelPage } from '#lib/channelPaging';
	import { openedChannel } from '#lib/shorts/store';
	import { proxyGoogleImage } from '#lib/images';
	import { _ } from '#lib/i18n/index';
	import { cleanNumber } from '#lib/numbers';
	import { channelCacheStore, interfaceHideShorts } from '#lib/store';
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
	import { channelView, keepView, type ChannelView, type Tab } from '#lib/newui/channelViews';
	import { cameBack, currentEntry } from '#lib/newui/scrollMemory';
	import { addToast } from '#lib/components/Toast.svelte';
	import { markChannelSeen } from '#lib/newui/uploadsSeen';
	import SubscribeButton from '#lib/newui/SubscribeButton.svelte';

	let { data }: { data: { streamed?: { details?: Promise<unknown> } } } = $props();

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

	// Back from a video or the Shorts pager: the tab, the order and the pages it was left with.
	const entry = currentEntry();
	const left = untrack(() => {
		const view = cameBack() ? channelView(page.params.slug as string, entry) : undefined;
		return view?.tab === 'shorts' && $interfaceHideShorts ? undefined : view;
	});
	if (left) {
		({ tab, sortBy, displayContent } = left);
		if (left.search) {
			showSearch = true;
			searchText = left.search.text;
			displayContent = left.search.found;
		}
	}

	const placeholders = Array.from({ length: 12 }, (_, index) => index);
	const slug = $derived(page.params.slug as string);
	const cached = $derived($channelCacheStore[slug]);
	const channel = $derived(cached?.channel);

	// Opening the page counts as seeing what the channel uploaded so far.
	$effect(() => {
		markChannelSeen(slug);
	});

	// The last list that was on screen: where a choice that cannot load goes back to.
	let settled: ChannelView | undefined = left && { ...left };

	$effect(() => {
		if (!cached || slug === left?.slug) return;
		displayContent = cached.displayContent.videos;
		settled = {
			slug,
			tab: 'videos',
			sortBy: 'newest',
			displayContent: cached.displayContent.videos
		};
	});

	const tabs = $derived(
		[
			{ id: 'videos', label: $_('videoTabs.videos') },
			{ id: 'shorts', label: $_('videoTabs.shorts') },
			{ id: 'streams', label: $_('newUi.chips.live') },
			{ id: 'playlists', label: $_('videoTabs.playlists') }
		].filter(
			(entry) =>
				channel?.tabs.includes(entry.id) && !(entry.id === 'shorts' && $interfaceHideShorts)
		)
	);

	const items = $derived(
		displayContent
			? 'videos' in displayContent
				? displayContent.videos
				: displayContent.playlists
			: undefined
	);

	// What was asked for last: an answer that comes after another choice is dropped.
	let asked = 0;
	function settle(content: ChannelContent) {
		displayContent = content;
		settled = { slug, tab, sortBy, displayContent: content };
	}

	onDestroy(() => {
		clearTimeout(searchTimer);
		remember();
		if (!settled) return;
		const text = searchText.trim();
		const search =
			text && displayContent && !searchFailed && tab === 'videos'
				? { text: searchText, found: displayContent }
				: undefined;
		keepView({ ...settled, tab: tab === 'about' ? tab : settled.tab, search }, entry);
	});

	/** Before another choice: the list on screen, with the pages it has grown by. */
	function remember() {
		// What a search found is not the list of the tab.
		if (settled && displayContent && searchText.trim() === '')
			settled.displayContent = displayContent;
	}

	function goBack(failed = false) {
		if (settled) ({ tab, sortBy, displayContent } = settled);
		// Offline has its own notice.
		if (failed && navigator.onLine)
			addToast({ data: { text: $_('newUi.loadFailed'), icon: 'error' } });
	}

	/** The videos the search was opened over. */
	const listed = () => settled?.displayContent ?? cached.displayContent.videos;

	let searchFailed = $state(false);
	function onSearch() {
		clearTimeout(searchTimer);
		const mine = ++asked;
		searchFailed = false;
		if (searchText.trim() === '') {
			displayContent = listed();
			return;
		}
		searchTimer = setTimeout(async () => {
			try {
				const found = await searchChannelContent(slug, searchText);
				if (mine === asked) displayContent = { videos: found };
			} catch {
				if (mine === asked) searchFailed = true;
			}
		}, 200);
	}

	function closeSearch() {
		asked++;
		searchFailed = false;
		if (searchText.trim() !== '') displayContent = listed();
		clearTimeout(searchTimer);
		searchText = '';
		showSearch = false;
	}

	// With no network a tab shows the first page this account saw there, when there is one; a sort
	// that cannot load leaves the page as it was.
	async function changeTab(next: string) {
		remember();
		closeSearch();
		const mine = ++asked;
		tab = next as Tab;
		if (tab === 'about') return;
		displayContent = undefined;
		try {
			const sort = sortBy;
			const content = await getChannelContent(slug, { type: tab, sortBy });
			// The page's own copy is a reactive proxy, which the database cannot store.
			if (next !== 'videos' && sort === 'newest' && window.indexedDB)
				void saveChannelTabSnapshot(localDb.feedSnapshots, slug, next as Tab, content);
			if (mine === asked) settle(content);
		} catch {
			const saved =
				tab !== 'videos' && sortBy === 'newest' && window.indexedDB
					? await readChannelTabSnapshot<Video, PlaylistPage>(localDb.feedSnapshots, slug, tab)
					: null;
			if (mine !== asked) return;
			if (saved) settle(saved as ChannelContent);
			else goBack(true);
		}
	}

	async function changeSort(next: ChannelSortBy) {
		remember();
		closeSearch();
		const mine = ++asked;
		sortBy = next;
		try {
			const content = await getChannelContent(slug, { type: tab as ChannelContentTypes, sortBy });
			if (mine === asked) settle(content);
		} catch {
			if (mine === asked) goBack(true);
		}
	}

	async function loadMore(event: InfiniteEvent) {
		if (!displayContent || tab === 'about') return;
		// Another tab, sort or search may replace the list while this page is on its way.
		const list = displayContent;

		const { more, ended } = await nextChannelPage(
			list,
			slug,
			{ type: tab, sortBy },
			getChannelContent
		);
		if (list !== displayContent) return;
		if (!more) {
			event.detail.complete();
			return;
		}

		if ('videos' in more && 'videos' in displayContent) {
			displayContent.videos = joined(displayContent.videos, more.videos, (video) => video.videoId);
		} else if ('playlists' in more && 'playlists' in displayContent) {
			displayContent.playlists = joined(
				displayContent.playlists,
				more.playlists,
				(playlist) => playlist.playlistId
			);
		}
		if (ended) event.detail.complete();
		else event.detail.loaded();
	}

	/** The Shorts pager goes on through the list it was opened from, in the order it has here. */
	function openShort() {
		if (displayContent && 'videos' in displayContent)
			openedChannel.set({ channelId: slug, sortBy, content: { ...displayContent } });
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
				<ItemGrid
					items={searchFailed ? [] : items}
					loading={searchFailed}
					layout={tab === 'shorts' ? 'shorts' : 'grid'}
					shortsOf={slug}
					onopen={tab === 'shorts' ? openShort : undefined}
				>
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
				{#if searchFailed}<LoadError onretry={onSearch} />{/if}
			{:else}
				<div
					class={tab === 'shorts'
						? 'grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8'
						: 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6'}
				>
					{#each placeholders as placeholder (placeholder)}
						<Skeleton class={['w-full', tab === 'shorts' ? 'aspect-[9/16]' : 'aspect-video']} />
					{/each}
				</div>
			{/if}
			<!-- A new list starts a new loader: one that reached an end never asks again. -->
			{#if displayContent && !searchFailed}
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
