<script lang="ts">
	import type { Image } from '#lib/api/model';
	import { _ } from '#lib/i18n/index';
	import { countValue } from '#lib/countText';
	import { cleanNumber } from '#lib/numbers';
	import { resolveChannelPath } from '#lib/paths';
	import ChannelAvatar from '../ChannelAvatar.svelte';
	import SubscribeButton from '../SubscribeButton.svelte';

	let {
		channel
	}: {
		channel: { authorId: string; subCountText: string; authorThumbnails: Image[]; author: string };
	} = $props();

	// YouTube's own label comes in English ("1.26M subscribers"); Invidious sends the number alone.
	const subscribers = $derived.by(() => {
		const text = channel.subCountText.replace(/ subscribers?$/, '');
		const count = countValue(text);
		return `${count === undefined ? text : cleanNumber(count)} ${$_('subscribers')}`;
	});
</script>

<div class="flex min-w-0 flex-wrap items-center gap-3">
	<a
		href={resolveChannelPath(channel.authorId)}
		class="min-h-11 flex min-w-0 flex-1 basis-32 items-center gap-3"
	>
		<ChannelAvatar label={channel.author} thumbnails={channel.authorThumbnails} size="lg" />
		<div class="flex min-w-0 flex-col">
			<span class="truncate text-sm font-medium">{channel.author}</span>
			{#if channel.subCountText}
				<span class="text-muted-foreground truncate text-xs">{subscribers}</span>
			{/if}
		</div>
	</a>
	{#key channel.authorId}
		<SubscribeButton authorId={channel.authorId} bell />
	{/key}
</div>
