<script lang="ts">
	import { getFeed } from '#lib/api/index';
	import type { PlaylistPageVideo, Video, VideoBase } from '#lib/api/model';
	import { feedCacheStore, feedLoadingStore } from '#lib/store';
	import InfiniteLoading, { type InfiniteEvent } from '#lib/components/InfiniteLoading.svelte';
	import ItemsList from '#lib/components/layout/ItemsList.svelte';
	import { resolve } from '$app/paths';
	import { _ } from '#lib/i18n/index';
	import Lazy from '#lib/newui/Lazy.svelte';
	import PageLoading from '#lib/components/PageLoading.svelte';
	import { isAndroidTv } from '#lib/utils';
	import { isYTBackend } from '#lib/backend';
	import { onSubscriptionFeedUpdated } from '#lib/api/youtubejs/subscriptions';
	import { _sortVideosByFavourites } from './+page';
	import { newInterfaceActive } from '#lib/newui/state';
	import { onMount } from 'svelte';
	import ShortsShelf from '#lib/components/ShortsShelf.svelte';
	import { shelvedShorts } from '#lib/shorts/store';
	import { withoutShelved } from '#lib/shorts/shelf';
	import { get } from 'svelte/store';
	import { loadSubscribedChannels } from '#lib/newui/channels';
	import { addToast } from '#lib/components/Toast.svelte';

	let currentPage = 1;
	let multipleActions = $state(false);
	let mode = $state<'channels' | 'videos'>('channels');

	// Loaded on demand, never in the old interface's bundle path (docs/NEW-UI.md, "Isolation").
	let NewFeed = $state<typeof import('#lib/newui/NewSubscriptions.svelte').default | null>(null);
	$effect(() => {
		if ($newInterfaceActive && !import.meta.env.TIZEN_BUILD && !NewFeed) {
			void import('#lib/newui/NewSubscriptions.svelte').then(
				(module) => (NewFeed = module.default)
			);
		}
	});
	const loadInfinite = import.meta.env.TIZEN_BUILD
		? undefined
		: () => import('#lib/newui/Infinite.svelte');
	let videos: (VideoBase | Video | PlaylistPageVideo)[] = $derived($feedCacheStore.subscription);

	onMount(() => {
		let mounted = true;
		const unsubscribe = onSubscriptionFeedUpdated(() => {
			if (!isYTBackend()) return;
			void (async () => {
				const feed = await getFeed(100 * currentPage, 1);
				const updated = await _sortVideosByFavourites([...feed.notifications, ...feed.videos]);
				if (mounted) feedCacheStore.set({ ...get(feedCacheStore), subscription: updated });
			})().catch((error) => console.error('Failed to update subscription feed', error));
		});
		return () => {
			mounted = false;
			unsubscribe();
		};
	});

	// With no connection the page keeps what it shows (the saved first page included): the Offline
	// notice is already up, so only a failure on a working connection says anything.
	function loadFailed() {
		if (navigator.onLine)
			addToast({ closeDelay: 4000, data: { text: get(_)('tv.loadFailed'), icon: 'error' } });
	}

	// More pages stop at a failed one and try again when the connection returns.
	let retryKey = $state(1);
	onMount(() => {
		const retry = () => retryKey++;
		window.addEventListener('online', retry);
		return () => window.removeEventListener('online', retry);
	});

	// Pull to refresh on the phone: the first page again, and the channel list.
	async function reload() {
		try {
			const feed = await getFeed(100, 1);
			currentPage = 1;
			const updated = await _sortVideosByFavourites([...feed.notifications, ...feed.videos]);
			feedCacheStore.set({ ...get(feedCacheStore), subscription: updated });
			void loadSubscribedChannels(true);
		} catch {
			loadFailed();
		}
	}

	async function loadMore(event: InfiniteEvent) {
		currentPage++;

		try {
			const feed = await getFeed(100, currentPage);
			// Invidious puts unread videos in `notifications`, so a full page can have no `videos`.
			const newVideos = [...feed.notifications, ...feed.videos];
			if (newVideos.length === 0) {
				event.detail.complete();
			} else {
				videos = [...videos, ...newVideos];
				feedCacheStore.set({ ...get(feedCacheStore), subscription: videos });
				event.detail.loaded();
			}
		} catch (error) {
			currentPage--;
			// The new interface's list offers the page again (Infinite.svelte).
			if ($newInterfaceActive) throw error;
			event.detail.complete();
			loadFailed();
		}
	}
</script>

{#if $newInterfaceActive}
	{#if !$feedLoadingStore}
		{#if NewFeed}<NewFeed videos={videos ?? []} bind:mode onrefresh={reload} />{/if}
		{#if mode === 'videos'}{#key retryKey}<Lazy load={loadInfinite} onload={loadMore} />{/key}{/if}
	{:else}
		<PageLoading />
	{/if}
{:else}
	<nav class="right-align">
		{#if !isAndroidTv() && (videos?.length ?? 0) > 0}
			<button
				class="button surface-container-highest"
				aria-label="Bulk actions"
				aria-pressed={multipleActions}
				onclick={() => (multipleActions = !multipleActions)}
			>
				<i>checklist</i><span class="m l">Bulk actions</span>
			</button>
		{/if}
		<a class="button surface-container-highest" href={resolve('/(app)/subscriptions/manage')}>
			{$_('subscriptions.manageSubscriptions')}
		</a>
	</nav>
	<div class="space"></div>

	{#if !$feedLoadingStore}
		<ShortsShelf />
		<ItemsList
			items={withoutShelved(videos ?? [], $shelvedShorts)}
			bind:multipleActions
			showActionButton={false}
		/>
		<InfiniteLoading on:infinite={loadMore} identifier={retryKey} />
	{:else}
		<PageLoading />
	{/if}
{/if}
