<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import { onMount, untrack } from 'svelte';
	import { get } from 'svelte/store';
	import { getFeed } from '#lib/api/index';
	import { addToast } from '#lib/components/Toast.svelte';
	import { isItemFiltered } from '#lib/filtering/index';
	import type { FeedItem, FeedItems } from '#lib/feed';
	import { chipLabel, steadyChips, topicChips } from '#lib/feed/engine/chips';
	import { activeGroups, priorityOf } from '#lib/feed/engine/profile';
	import type { ShelfItem } from '#lib/feed/engine/shelves';
	import { dontRecommendChannel, notInterested, prioritise } from '#lib/feed/feedActions';
	import {
		buildHome,
		loadMoreSources,
		loadSources,
		loadTopicSources,
		type HomeSources,
		type KnownVideo
	} from '#lib/feed/homeData';
	import type { HomeCardActions } from '#lib/feed/homeCard';
	import { layoutSections, reasonText } from '#lib/feed/homeModel';
	import { feedProfileStore, syncProfile } from '#lib/feed/profileStore';
	import { _ } from '#lib/i18n/index';
	import { feedCacheStore, interfaceHideShorts } from '#lib/store';
	import type { ThumbnailVideo } from '#lib/thumbnail';
	import * as ToggleGroup from '#lib/newui/ui/toggle-group/index.js';
	import { Button } from '#lib/newui/ui/button/index.js';
	import CardSkeletons from './CardSkeletons.svelte';
	import GroupEditor from './GroupEditor.svelte';
	import PullToRefresh from './PullToRefresh.svelte';
	import ItemGrid from './ItemGrid.svelte';
	import LoadError from './LoadError.svelte';
	import ShortsShelf from './ShortsShelf.svelte';
	import VideoCard from './VideoCard.svelte';
	import WhySheet from './WhySheet.svelte';
	import { loadSubscribedChannels, subscribedChannels } from './channels';

	let groupId = $state('all');
	let sources = $state<HomeSources | undefined>();
	let creating = $state(false);
	// Set once the first sources and feed page have answered, whatever they said.
	let sourcesAnswered = $state(false);
	let feedAnswered = $state(false);
	let feedFailed = $state(false);
	const ready = $derived(sourcesAnswered && feedAnswered);
	let whyOpen = $state(false);
	let why = $state<{ video: ThumbnailVideo; text: string } | undefined>();
	// The ranking reads this copy, so impressions and clicks never reshuffle what is on screen;
	// an action or a new source refreshes it.
	let snapshot = $state(get(feedProfileStore));
	let now = $state(Date.now());

	const feed = $derived(($feedCacheStore.subscription ?? []) as FeedItems);
	const groups = $derived(activeGroups($feedProfileStore));
	let shownChips: string[] = [];
	function inPlace(next: string[]): string[] {
		shownChips = steadyChips(shownChips, next);
		return shownChips;
	}
	const chips = $derived(inPlace(topicChips(snapshot, now)));
	const topic = $derived(groupId.startsWith('topic:') ? groupId.slice(6) : undefined);
	let topicSources = $state<HomeSources['recommendations']>([]);
	let topicLoading = $state(false);
	$effect(() => {
		const wanted = topic;
		topicLoading = !!wanted;
		if (!wanted) return void (topicSources = []);
		void loadTopicSources(
			wanted,
			untrack(() => [...(sources?.history ?? []), ...feed] as KnownVideo[])
		)
			.then((found) => {
				if (topic === wanted) topicSources = found;
			})
			.finally(() => {
				if (topic === wanted) topicLoading = false;
			});
	});
	const result = $derived(
		buildHome(feed as never[], sources, snapshot, {
			now,
			groupId: groupId === 'all' || topic ? undefined : groupId,
			topic,
			extra: topicSources,
			subscribed: $subscribedChannels.map((c) => c.authorId)
		})
	);
	const blocks = $derived(layoutSections(result.sections));

	// More to rank once the end is reached: the next page of the subscription feed, then the next
	// watched videos' related lists. Both run dry, and then the end is the end.
	let feedPage = 1;
	let loadingMore = false;
	let exhausted = $state(false);
	let moreFailed = $state(false);
	// Bumped after each batch so the observer looks again: a sentinel still in view fires no new event.
	let batch = $state(0);
	let sentinel: HTMLElement | undefined = $state();

	async function loadMore() {
		if (loadingMore || exhausted || !sources) return;
		loadingMore = true;
		try {
			const page = await getFeed(100, feedPage + 1).catch(() => undefined);
			const fresh = page ? [...page.notifications, ...page.videos] : [];
			if (fresh.length) {
				feedPage++;
				const known = new Set(
					(get(feedCacheStore).subscription ?? []).map((v) => (v as FeedItem).videoId)
				);
				const added = fresh.filter((v) => !known.has((v as FeedItem).videoId));
				feedCacheStore.set({
					...get(feedCacheStore),
					subscription: [...(get(feedCacheStore).subscription ?? []), ...added] as never
				});
				if (added.length) return void refresh();
			}
			const more = await loadMoreSources(sources);
			if (!more) {
				if (page) exhausted = true;
				else moreFailed = true;
				return;
			}
			sources = more;
			refresh();
		} catch {
			moreFailed = true;
		} finally {
			loadingMore = false;
			batch++;
		}
	}

	function retryMore() {
		moreFailed = false;
		void loadMore();
	}

	$effect(() => {
		void batch;
		void sources;
		if (!sentinel || exhausted || moreFailed) return;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((e) => e.isIntersecting)) void loadMore();
			},
			{ rootMargin: '600px' }
		);
		observer.observe(sentinel);
		return () => observer.disconnect();
	});

	// Pull to refresh: a new first page of the feed and new related sources, then the ranking again.
	async function reload() {
		const [first, loaded] = await Promise.all([
			getFeed(100, 1).catch(() => undefined),
			loadSources(get(feedProfileStore)).catch(() => undefined)
		]);
		if (first) {
			feedCacheStore.set({
				...get(feedCacheStore),
				subscription: [...first.notifications, ...first.videos] as never
			});
		}
		if (loaded) sources = loaded;
		feedFailed = !first;
		feedPage = 1;
		exhausted = false;
		moreFailed = false;
		refresh();
		void loadSubscribedChannels(true);
	}

	/** Home came up empty for want of an answer: from the start, as when it opens. */
	async function retry() {
		feedAnswered = false;
		await reload();
		feedAnswered = true;
	}

	function refresh() {
		snapshot = get(feedProfileStore);
		now = Date.now();
	}

	function video(item: ShelfItem): FeedItem | undefined {
		const raw = result.raw.get(item.videoId) as FeedItem | undefined;
		return raw && !isItemFiltered(raw) ? raw : undefined;
	}
	const shown = (items: ShelfItem[]) => items.map(video).filter((item): item is FeedItem => !!item);
	const reasons = $derived.by(() => {
		const map: Record<string, string> = {};
		for (const section of result.sections)
			for (const item of section.items) map[item.videoId] = item.reason;
		return map;
	});

	function undoable(text: string, undo: () => void) {
		addToast({
			data: { text, action: { text: $_('newUi.home.undo'), action: () => (undo(), refresh()) } }
		});
	}

	const actions: HomeCardActions = {
		notInterested: (v: ThumbnailVideo) => {
			const channelId = 'authorId' in v ? (v.authorId ?? '') : '';
			undoable(
				$_('newUi.home.videoHidden'),
				notInterested({ videoId: v.videoId, channelId, title: v.title })
			);
			refresh();
		},
		dontRecommendChannel: (v) => {
			const channel = 'authorId' in v ? v.authorId : undefined;
			if (!channel) return;
			undoable($_('newUi.home.channelHidden', { name: v.author }), dontRecommendChannel(channel));
			refresh();
		},
		why: (v) => {
			const reason = reasonText(reasons[v.videoId] ?? 'explore');
			const value =
				reason.param === 'video' ? (result.titles[reason.value ?? ''] ?? '') : (reason.value ?? '');
			why = {
				video: v,
				text: $_(reason.key, { topic: value, title: value, name: v.author })
			};
			whyOpen = true;
		},
		showMore: (v) => {
			const channel = 'authorId' in v ? v.authorId : undefined;
			if (!channel) return;
			const next = priorityOf(get(feedProfileStore), channel) === 'more' ? 'normal' : 'more';
			prioritise(channel, next);
			addToast({
				data: {
					text: $_(next === 'more' ? 'newUi.home.moreOften' : 'newUi.home.normalNow', {
						name: v.author
					})
				}
			});
			refresh();
		},
		showLess: (v) => {
			const channel = 'authorId' in v ? v.authorId : undefined;
			if (!channel) return;
			const next = priorityOf(get(feedProfileStore), channel) === 'less' ? 'normal' : 'less';
			prioritise(channel, next);
			addToast({
				data: {
					text: $_(next === 'less' ? 'newUi.home.lessOften' : 'newUi.home.normalNow', {
						name: v.author
					})
				}
			});
			refresh();
		},
		priority: (channelId) => priorityOf(get(feedProfileStore), channelId)
	};

	function title(block: (typeof blocks)[number]): string {
		if (block.kind !== 'shelf') return '';
		const section = block.section;
		if (section.kind === 'continue') return $_('newUi.home.continue');
		if (section.kind === 'because') return $_('newUi.home.because', { title: section.seed.title });
		if (section.kind === 'digest')
			return $_('newUi.home.digest', { name: result.channelNames[section.channelId] ?? '' });
		return $_('newUi.home.explore');
	}

	onMount(() => {
		void loadSubscribedChannels();
		void syncProfile().then(refresh);
		void loadSources(get(feedProfileStore))
			.then((loaded) => {
				sources = loaded;
				refresh();
			})
			.finally(() => (sourcesAnswered = true));
		// A page that already holds the subscription feed paints at once.
		if (get(feedCacheStore).subscription?.length) {
			feedAnswered = true;
			return;
		}
		void getFeed(100, 1)
			.then((loaded) => {
				const list = [...loaded.notifications, ...loaded.videos];
				feedCacheStore.set({ ...get(feedCacheStore), subscription: list as never });
				refresh();
			})
			.catch(() => (feedFailed = true))
			.finally(() => (feedAnswered = true));
	});
</script>

<PullToRefresh onrefresh={reload}>
	<div data-slot="feed" class="flex flex-col gap-4 p-4">
		<div class="flex items-center gap-2 overflow-x-auto p-1 [scrollbar-width:none] [&>*]:shrink-0">
			<ToggleGroup.Root
				type="single"
				variant="outline"
				spacing={2}
				value={groupId}
				onValueChange={(value) => {
					groupId = value || 'all';
					refresh();
				}}
			>
				<ToggleGroup.Item value="all">{$_('newUi.chips.all')}</ToggleGroup.Item>
				{#each chips as chip (chip)}
					<ToggleGroup.Item value={`topic:${chip}`}>{chipLabel(chip)}</ToggleGroup.Item>
				{/each}
				{#each groups as group (group.id)}
					<ToggleGroup.Item value={group.id}>{group.name}</ToggleGroup.Item>
				{/each}
			</ToggleGroup.Root>
			<Button
				variant="outline"
				size="icon"
				aria-label={$_('newUi.home.newGroup')}
				onclick={() => (creating = true)}
			>
				<Plus />
			</Button>
		</div>

		{#if groupId === 'all' && !$interfaceHideShorts}<ShortsShelf />{/if}

		{#if blocks.length === 0}
			{#if !ready || topicLoading}
				<CardSkeletons />
			{:else if feedFailed}
				<LoadError onretry={() => void retry()} />
			{:else}
				<p class="text-muted-foreground p-8 text-center text-sm">{$_('tv.nothingYet')}</p>
			{/if}
		{/if}

		{#each blocks as block, index (index)}
			{#if block.kind === 'grid'}
				<ItemGrid items={shown(block.items)} selectable={false} home={actions} />
			{:else}
				<section class="flex flex-col gap-2" aria-label={title(block)}>
					<h2 class="text-base font-semibold">{title(block)}</h2>
					<div class="flex gap-4 overflow-x-auto p-1 pb-2">
						{#each shown(block.items) as item, i (i)}
							<div class="w-72 shrink-0">
								<VideoCard video={item as ThumbnailVideo} home={actions} />
							</div>
						{/each}
					</div>
				</section>
			{/if}
		{/each}
		{#if moreFailed && blocks.length > 0}
			<LoadError onretry={retryMore} />
		{:else if !exhausted}
			<div bind:this={sentinel} class="h-px" aria-hidden="true"></div>
		{/if}
	</div>
</PullToRefresh>

{#if why}
	<WhySheet
		bind:open={whyOpen}
		title={why.video.title}
		reason={why.text}
		onShowLess={() => why && actions.showLess(why.video)}
		onNotInterested={() => why && actions.notInterested(why.video)}
	/>
{/if}

<GroupEditor bind:open={creating} onsaved={(id) => ((groupId = id), refresh())} />
