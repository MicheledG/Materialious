<script lang="ts">
	import { resolve } from '$app/paths';
	import { cleanNumber } from '#lib/numbers';
	import { _ } from '#lib/i18n/index';
	import type { Channel } from '#lib/api/model';
	import * as Card from '#lib/newui/ui/card/index.js';
	import ChannelAvatar from './ChannelAvatar.svelte';

	let { channel, horizontal = false }: { channel: Channel; horizontal?: boolean } = $props();
</script>

<a href={resolve('/(app)/channel/[slug]', { slug: channel.authorId })} class="block h-full min-w-0 rounded-xl focus-visible:ring-ring/50 focus-visible:ring-[3px]! focus-visible:outline-none">
	<Card.Root
		class={[
			'h-full items-center py-6 text-center',
			horizontal && 'sm:flex-row sm:gap-6 sm:px-6 sm:text-start'
		]}
	>
		<ChannelAvatar
			label={channel.author}
			thumbnails={channel.authorThumbnails}
			size="lg"
			class="size-20"
		/>
		<Card.Header class={['w-full items-center gap-1 px-4', horizontal && 'sm:items-start sm:px-0']}>
			<Card.Title class="w-full truncate">{channel.author}</Card.Title>
			<Card.Description class="text-xs">
				{cleanNumber(channel.subCount)}
				{$_('subscribers')}
			</Card.Description>
			{#if channel.description}
				<Card.Description class="line-clamp-2 text-xs">{channel.description}</Card.Description>
			{/if}
		</Card.Header>
	</Card.Root>
</a>
