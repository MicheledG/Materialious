<script lang="ts">
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import { SvelteSet } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import { _ } from '#lib/i18n/index';
	import { extractUniqueId, type FeedItems } from '#lib/feed';
	import { isItemFiltered } from '#lib/filtering/index';
	import type { ThumbnailVideo } from '#lib/thumbnail';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as ToggleGroup from '#lib/newui/ui/toggle-group/index.js';
	import ProfileAvatar from './ProfileAvatar.svelte';
	import VideoCard from './VideoCard.svelte';
	import { subscribedChannels } from './channels';
	import { channelsWithNewVideos, feedChips, filterFeed, type FeedChip } from './feedFilter';

	let { videos }: { videos: FeedItems } = $props();

	let chip = $state<FeedChip>('all');

	const now = Math.floor(Date.now() / 1000);
	const fresh = $derived(channelsWithNewVideos(videos as never[], now));
	const shown = $derived.by(() => {
		const seen = new SvelteSet<string>();
		return (filterFeed(videos as never[], chip, now) as FeedItems).filter((item) => {
			const id = extractUniqueId(item);
			if (isItemFiltered(item) || seen.has(id)) return false;
			seen.add(id);
			return true;
		});
	});
</script>

<div data-slot="feed" class="@container flex flex-col gap-4 p-4">
	{#if $subscribedChannels.length > 0}
		<div class="flex gap-4 overflow-x-auto p-1 md:hidden">
			{#each $subscribedChannels as channel (channel.authorId)}
				<a
					class="flex w-16 shrink-0 flex-col items-center gap-1"
					href={resolve('/(app)/channel/[slug]', { slug: channel.authorId })}
				>
					<ProfileAvatar
						label={channel.author}
						class={fresh.has(channel.authorId)
							? 'size-14 ring-primary ring-2 ring-offset-2'
							: 'size-14'}
					/>
					<span class="w-full truncate text-center text-xs">{channel.author}</span>
				</a>
			{/each}
		</div>
	{/if}

	<div class="flex items-center gap-2">
		<ToggleGroup.Root
			type="single"
			variant="outline"
			spacing={2}
			value={chip}
			onValueChange={(value) => (chip = (value || 'all') as FeedChip)}
			class="flex-wrap"
		>
			{#each feedChips as id (id)}
				<ToggleGroup.Item value={id}>{$_(`newUi.chips.${id}`)}</ToggleGroup.Item>
			{/each}
		</ToggleGroup.Root>
		<Button
			variant="ghost"
			size="icon"
			class="ms-auto shrink-0"
			aria-label={$_('subscriptions.manageSubscriptions')}
			href={resolve('/(app)/subscriptions/manage')}
		>
			<SlidersHorizontal />
		</Button>
	</div>

	<div
		class="grid grid-cols-1 gap-4 @lg:grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-4 @7xl:grid-cols-5 @[104rem]:grid-cols-6"
	>
		{#each shown as item (extractUniqueId(item))}
			{#if 'videoId' in item}
				<VideoCard video={item as ThumbnailVideo} />
			{/if}
		{/each}
	</div>
</div>
