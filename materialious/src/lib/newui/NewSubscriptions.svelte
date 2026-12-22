<script lang="ts">
	import type { FeedItems } from '#lib/feed';
	import { _ } from '#lib/i18n/index';
	import * as Tabs from '#lib/newui/ui/tabs/index.js';
	import NewFeed from './NewFeed.svelte';
	import PullToRefresh from './PullToRefresh.svelte';
	import SubscriptionChannels from './SubscriptionChannels.svelte';
	import { rememberLatest } from './uploadsSeen';

	let {
		videos,
		mode = $bindable('channels'),
		onrefresh
	}: {
		videos: FeedItems;
		mode?: 'channels' | 'videos';
		onrefresh?: () => Promise<unknown>;
	} = $props();

	$effect(() => rememberLatest(videos as never[]));
</script>

{#snippet body()}
	<div data-slot="subscriptions" class="flex flex-col gap-2 p-4">
		<Tabs.Root value={mode} onValueChange={(next) => (mode = next as typeof mode)}>
			<Tabs.List class="w-full max-w-md self-center group-data-horizontal/tabs:h-auto">
				<Tabs.Trigger value="channels">{$_('newUi.subs.channels')}</Tabs.Trigger>
				<Tabs.Trigger value="videos">{$_('newUi.subs.videos')}</Tabs.Trigger>
			</Tabs.List>
		</Tabs.Root>
		{#if mode === 'channels'}
			<SubscriptionChannels {videos} />
		{:else}
			<NewFeed {videos} />
		{/if}
	</div>
{/snippet}

{#if onrefresh}
	<PullToRefresh {onrefresh}>{@render body()}</PullToRefresh>
{:else}
	{@render body()}
{/if}
