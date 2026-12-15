<script lang="ts">
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import { SvelteSet } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import { _ } from '#lib/i18n/index';
	import { extractUniqueId, type FeedItems } from '#lib/feed';
	import { isItemFiltered } from '#lib/filtering/index';
	import { interfaceHideShorts } from '#lib/store';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as ToggleGroup from '#lib/newui/ui/toggle-group/index.js';
	import ChannelAvatar from './ChannelAvatar.svelte';
	import ItemGrid from './ItemGrid.svelte';
	import ShortsShelf from './ShortsShelf.svelte';
	import { shelvedShorts } from '#lib/shorts/store';
	import { withoutShelved } from '#lib/shorts/shelf';
	import { subscribedChannels } from './channels';
	import {
		channelsWithNewVideos,
		feedChips,
		filterFeed,
		newFirst,
		type FeedChip
	} from './feedFilter';
	import { uploadsSeen } from './uploadsSeen';

	let { videos }: { videos: FeedItems } = $props();

	let chip = $state<FeedChip>('all');
	// With Shorts hidden the Videos chip would show what All shows.
	const chips = $derived(feedChips.filter((id) => id !== 'videos' || !$interfaceHideShorts));
	$effect(() => {
		if (!chips.includes(chip)) chip = 'all';
	});

	const now = Math.floor(Date.now() / 1000);
	const fresh = $derived(channelsWithNewVideos(videos as never[], now, $uploadsSeen));
	const strip = $derived(newFirst($subscribedChannels, fresh));
	const shown = $derived.by(() => {
		const seen = new SvelteSet<string>();
		const feed = filterFeed(videos as never[], chip, now) as FeedItems;
		// A clip in the shelf is not shown again in the grid.
		return (chip === 'all' ? withoutShelved(feed, $shelvedShorts) : feed).filter((item) => {
			const id = extractUniqueId(item);
			if (isItemFiltered(item) || seen.has(id)) return false;
			seen.add(id);
			return true;
		});
	});
</script>

<div data-slot="feed" class="flex flex-col gap-4 p-4">
	{#if $subscribedChannels.length > 0}
		<div class="flex gap-4 overflow-x-auto p-1 md:hidden">
			{#each strip as channel (channel.authorId)}
				<a
					class="flex w-16 shrink-0 flex-col items-center gap-1 rounded-md focus-visible:ring-ring/50 focus-visible:ring-[3px]! focus-visible:outline-none"
					href={resolve('/(app)/channel/[slug]', { slug: channel.authorId })}
				>
					<ChannelAvatar
						label={channel.author}
						channelId={channel.authorId}
						class={fresh.has(channel.authorId)
							? 'size-14 ring-primary ring-2 ring-offset-2'
							: 'size-14'}
					/>
					<span class="w-full truncate text-center text-xs">{channel.author}</span>
				</a>
			{/each}
		</div>
	{/if}

	<ItemGrid items={shown}>
		{#snippet shelf()}
			{#if chip === 'all'}<ShortsShelf />{/if}
		{/snippet}
		{#snippet toolbar()}
			<ToggleGroup.Root
				type="single"
				variant="outline"
				spacing={2}
				value={chip}
				onValueChange={(value) => (chip = (value || 'all') as FeedChip)}
			>
				{#each chips as id (id)}
					<ToggleGroup.Item value={id}>{$_(`newUi.chips.${id}`)}</ToggleGroup.Item>
				{/each}
			</ToggleGroup.Root>
		{/snippet}
		{#snippet actions()}
			<Button
				variant="ghost"
				size="icon"
				class="shrink-0"
				aria-label={$_('subscriptions.manageSubscriptions')}
				href={resolve('/(app)/subscriptions/manage')}
			>
				<SlidersHorizontal />
			</Button>
		{/snippet}
	</ItemGrid>
</div>
