<script lang="ts">
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import UserX from '@lucide/svelte/icons/user-x';
	import type { Snippet } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { _ } from '#lib/i18n/index';
	import { extractUniqueId, type FeedItem, type FeedItems } from '#lib/feed';
	import { isItemFiltered } from '#lib/filtering/index';
	import { filterContentListStore } from '#lib/store';
	import type { ThumbnailVideo } from '#lib/thumbnail';
	import type { Channel, HashTag, Playlist, PlaylistPage } from '#lib/api/model';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { Toggle } from '#lib/newui/ui/toggle/index.js';
	import AddToPlaylist from './AddToPlaylist.svelte';
	import ChannelCard from './ChannelCard.svelte';
	import HashtagCard from './HashtagCard.svelte';
	import PlaylistCard from './PlaylistCard.svelte';
	import VideoCard from './VideoCard.svelte';
	import { hideSelected } from './bulk';
	import type { HomeCardActions } from '#lib/feed/homeCard';

	interface Props {
		items: FeedItems;
		playlistId?: string;
		/** Adds a Select toggle that turns the cards into a checklist with bulk actions. */
		selectable?: boolean;
		/** A list is a single column of wide rows, as search results are in YouTube; Shorts have upright covers. */
		layout?: 'grid' | 'list' | 'shorts';
		/** With the Shorts layout: the channel they are of, which the Shorts pager goes on through. */
		shortsOf?: string;
		/** A card is opened. */
		onopen?: () => void;
		/** Bulk action removing the selected items from where they are listed (history). */
		onRemove?: (items: FeedItem[]) => void | Promise<void>;
		toolbar?: Snippet;
		/** Buttons after the Select toggle. */
		actions?: Snippet;
		/** A shelf between the toolbar and the grid (Shorts on Home). */
		shelf?: Snippet;
		/** Home: the recommendation actions of each video's menu. */
		home?: HomeCardActions;
		/** Short rows with small thumbnails, in place of the grid. */
		compact?: boolean;
		/** A heading above each run of items that share one. */
		heading?: (item: FeedItem) => string;
		/** The items are not in yet: an empty list is not "no results". */
		loading?: boolean;
	}

	let {
		items,
		playlistId = '',
		selectable = true,
		layout = 'grid',
		shortsOf = '',
		onopen,
		onRemove,
		toolbar,
		actions,
		shelf,
		home,
		compact = false,
		heading,
		loading = false
	}: Props = $props();
	const list = $derived(layout === 'list');
	const shorts = $derived(layout === 'shorts');

	let selecting = $state(false);
	const selectedIds = new SvelteSet<string>();

	const visible = $derived.by(() => {
		// Re-run when the content filters change.
		void $filterContentListStore;
		return items.filter((item) => !isItemFiltered(item));
	});
	const selectedItems = $derived(visible.filter((item) => selectedIds.has(extractUniqueId(item))));
	const selectedVideoIds = $derived(
		selectedItems.filter((item) => 'videoId' in item).map((item) => item.videoId)
	);
	const allSelected = $derived(
		visible.length > 0 && visible.every((item) => selectedIds.has(extractUniqueId(item)))
	);

	function toggle(id: string) {
		if (selectedIds.has(id)) selectedIds.delete(id);
		else selectedIds.add(id);
	}

	function finish() {
		selecting = false;
		selectedIds.clear();
	}

	$effect(() => {
		if (!selecting) selectedIds.clear();
	});
</script>

<div class="flex flex-col gap-4">
	{#if toolbar || actions || (selectable && visible.length > 0)}
		<div class="flex items-center gap-2">
			<div
				class="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto p-1 [scrollbar-width:none] [&>*]:shrink-0"
			>
				{@render toolbar?.()}
			</div>
			<div class="flex shrink-0 items-center gap-2">
				{#if selectable && visible.length > 0}
					<Toggle variant="outline" bind:pressed={selecting} aria-label={$_('newUi.select')}>
						<ListChecks />
						<span class="hidden sm:inline">{$_('newUi.select')}</span>
					</Toggle>
				{/if}
				{@render actions?.()}
			</div>
		</div>
	{/if}

	{#if selecting}
		<div class="flex flex-wrap items-center gap-2" role="toolbar" aria-label={$_('newUi.select')}>
			<span class="me-2 text-sm font-medium"
				>{$_('newUi.selected', { count: selectedIds.size })}</span
			>
			<Button
				variant="outline"
				size="sm"
				onclick={() => {
					if (allSelected) selectedIds.clear();
					else for (const item of visible) selectedIds.add(extractUniqueId(item));
				}}
			>
				{allSelected ? $_('newUi.selectNone') : $_('newUi.selectAll')}
			</Button>
			{#if selectedVideoIds.length > 0}
				<AddToPlaylist videoIds={selectedVideoIds} ondone={finish} />
				<Button
					variant="outline"
					size="sm"
					onclick={() => hideSelected(selectedItems, 'videoId') && finish()}
				>
					<EyeOff />
					{$_('newUi.hideVideos')}
				</Button>
				<Button
					variant="outline"
					size="sm"
					onclick={() => hideSelected(selectedItems, 'authorId') && finish()}
				>
					<UserX />
					{$_('newUi.hideChannels')}
				</Button>
				{#if onRemove}
					<Button
						variant="outline"
						size="sm"
						onclick={async () => {
							await onRemove(selectedItems);
							finish();
						}}
					>
						<Trash2 />
						{$_('newUi.remove')}
					</Button>
				{/if}
			{/if}
		</div>
	{/if}

	{@render shelf?.()}

	{#if visible.length === 0 && !loading}
		<p class="text-muted-foreground text-sm">{$_('noResult')}</p>
	{/if}

	<div
		class={list || compact
			? 'mx-auto flex w-full max-w-5xl flex-col gap-4'
			: shorts
				? 'grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-8'
				: 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6'}
	>
		{#each visible as item, index (index)}
			{@const id = extractUniqueId(item)}
			{#if heading && (index === 0 || heading(visible[index - 1]) !== heading(item))}
				<h2 class="col-span-full text-sm font-semibold">{heading(item)}</h2>
			{/if}
			{#if 'videoId' in item}
				<VideoCard
					video={item as ThumbnailVideo}
					{playlistId}
					{selecting}
					horizontal={list}
					{compact}
					upright={shorts}
					shortsOf={shorts ? shortsOf : ''}
					{onopen}
					selected={selectedIds.has(id)}
					onselect={() => toggle(id)}
					onremove={onRemove ? () => onRemove([item]) : undefined}
					{home}
				/>
			{:else if 'playlistId' in item}
				<PlaylistCard playlist={item as Playlist | PlaylistPage} horizontal={list} />
			{:else if 'subCount' in item}
				<ChannelCard channel={item as Channel} horizontal={list} />
			{:else if 'channelCount' in item}
				<HashtagCard hashtag={item as HashTag} />
			{/if}
		{/each}
	</div>
</div>
