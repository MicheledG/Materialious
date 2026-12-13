<script lang="ts">
	import { onMount } from 'svelte';
	import { get } from 'svelte/store';
	import { getFeed } from '#lib/api/index';
	import { addToast } from '#lib/components/Toast.svelte';
	import { extractUniqueId, type FeedItems } from '#lib/feed';
	import { homeOrder, type HomeFeedChip } from '#lib/home/homeItems';
	import {
		hiddenSignals,
		hideChannel,
		hideVideo,
		homeRecommender,
		recommendedItems
	} from '#lib/home/homeFeed';
	import type { RankCandidate } from '#lib/home/homeRanker';
	import { keepingPrefix } from '#lib/home/homeRanker';
	import { _ } from '#lib/i18n/index';
	import {
		feedCacheStore,
		homeHiddenChannelsStore,
		homeHiddenVideosStore,
		interfaceHideShorts
	} from '#lib/store';
	import type { ThumbnailVideo } from '#lib/thumbnail';
	import * as ToggleGroup from '#lib/newui/ui/toggle-group/index.js';
	import ItemGrid from './ItemGrid.svelte';
	import ShortsShelf from './ShortsShelf.svelte';
	import { loadSubscribedChannels } from './channels';

	const chips: readonly HomeFeedChip[] = ['all', 'today', 'live'];

	let chip = $state<HomeFeedChip>('all');
	let recommendations = $state<RankCandidate[]>([]);
	let base = $state<{ watched: Set<string>; seen: Set<string> } | undefined>();

	const videos = $derived(($feedCacheStore.subscription ?? []) as FeedItems);
	const nowSeconds = $derived.by(() => {
		void videos;
		void recommendations;
		return Math.floor(Date.now() / 1000);
	});

	const ranked = $derived(
		homeOrder(
			videos as never[],
			recommendations,
			hiddenSignals(base, $homeHiddenVideosStore, $homeHiddenChannelsStore),
			chip,
			nowSeconds
		)
	);

	// What is on screen keeps its place when the recommendations arrive; only what is below it moves.
	let shownIds: string[] = [];
	const order = $derived.by(() => {
		const keep = typeof window !== 'undefined' && window.scrollY > 0 ? shownIds.length : 0;
		return keepingPrefix(shownIds, keep, ranked);
	});
	$effect(() => {
		shownIds = order;
	});

	const items = $derived.by(() => {
		const byId: Record<string, FeedItems[number]> = {};
		for (const item of videos) byId[extractUniqueId(item)] = item;
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a local lookup, not state
		const taken = new Set<string>();
		const list: FeedItems = [];
		for (const id of order) {
			const item = byId[id] ?? recommendedItems.get(id);
			if (item && !taken.has(id)) {
				taken.add(id);
				list.push(item);
			}
		}
		return list;
	});

	async function loadRecommendations(force = false) {
		try {
			const signals = await homeRecommender.load(force);
			base = { watched: signals.watched, seen: signals.seen };
			recommendations = signals.recommendations;
		} catch {
			// Home is complete without them.
		}
	}

	onMount(() => {
		void loadSubscribedChannels();
		void loadRecommendations();
		// A page that already holds the subscription feed paints at once.
		if (get(feedCacheStore).subscription?.length) return;
		void getFeed(100, 1)
			.then((feed) => {
				const list = [...feed.notifications, ...feed.videos];
				feedCacheStore.set({ ...get(feedCacheStore), subscription: list as never });
			})
			.catch(() => undefined);
	});

	function undoable(text: string, undo: () => void) {
		addToast({
			data: { text, action: { text: $_('newUi.home.undo'), action: undo } }
		});
	}

	function notInterested(video: ThumbnailVideo) {
		undoable($_('newUi.home.videoHidden'), hideVideo(video.videoId));
	}

	function dontRecommend(video: ThumbnailVideo) {
		const channelId = 'authorId' in video ? video.authorId : '';
		if (!channelId) return;
		undoable($_('newUi.home.channelHidden', { name: video.author }), hideChannel(channelId));
	}
</script>

<div data-slot="feed" class="flex flex-col gap-4 p-4">
	<ItemGrid
		{items}
		selectable={false}
		onNotInterested={notInterested}
		onDontRecommendChannel={dontRecommend}
	>
		{#snippet shelf()}
			{#if chip === 'all' && !$interfaceHideShorts}<ShortsShelf />{/if}
		{/snippet}
		{#snippet toolbar()}
			<ToggleGroup.Root
				type="single"
				variant="outline"
				spacing={2}
				value={chip}
				onValueChange={(value) => (chip = (value || 'all') as HomeFeedChip)}
			>
				{#each chips as id (id)}
					<ToggleGroup.Item value={id}>{$_(`newUi.chips.${id}`)}</ToggleGroup.Item>
				{/each}
			</ToggleGroup.Root>
		{/snippet}
	</ItemGrid>
</div>
