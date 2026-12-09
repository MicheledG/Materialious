<script lang="ts">
	import { resolve } from '$app/paths';
	import { _ } from '#lib/i18n/index';
	import ItemsList from '#lib/components/layout/ItemsList.svelte';
	import type { FeedItems } from '#lib/feed';
	import Avatar from './Avatar.svelte';
	import { subscribedChannels } from './channels';
	import { channelsWithNewVideos, feedChips, filterFeed, type FeedChip } from './feedFilter';

	interface Props {
		videos: FeedItems;
		multipleActions: boolean;
	}

	let { videos, multipleActions = $bindable(false) }: Props = $props();

	let chip = $state<FeedChip>('all');

	const now = Math.floor(Date.now() / 1000);
	const fresh = $derived(channelsWithNewVideos(videos as never[], now));
	const shown = $derived(filterFeed(videos as never[], chip, now) as FeedItems);
</script>

<div class="nu-feed">
	{#if $subscribedChannels.length > 0}
		<div class="nu-strip">
			{#each $subscribedChannels as channel (channel.authorId)}
				<a class="nu-sc" href={resolve('/(app)/channel/[slug]', { slug: channel.authorId })}>
					<span class="nu-scr" class:fresh={fresh.has(channel.authorId)}>
						<Avatar label={channel.author} size={56} />
					</span>
					<span class="nu-scn">{channel.author}</span>
				</a>
			{/each}
		</div>
	{/if}

	<div class="nu-chips" role="tablist">
		{#each feedChips as id (id)}
			<button
				type="button"
				role="tab"
				class="nu-chip"
				class:on={chip === id}
				aria-selected={chip === id}
				onclick={() => (chip = id)}>{$_(`newUi.chips.${id}`)}</button
			>
		{/each}
		<span class="nu-grow"></span>
		<button
			type="button"
			class="nu-icon"
			aria-label="Bulk actions"
			aria-pressed={multipleActions}
			onclick={() => (multipleActions = !multipleActions)}><i>checklist</i></button
		>
		<a
			class="nu-icon"
			aria-label={$_('subscriptions.manageSubscriptions')}
			href={resolve('/(app)/subscriptions/manage')}><i>tune</i></a
		>
	</div>

	<ItemsList items={shown} bind:multipleActions showActionButton={false} />
</div>
