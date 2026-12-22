<script lang="ts">
	import type { Image } from '#lib/api/model';
	import { resolveChannelPath } from '#lib/paths';
	import ChannelAvatar from '../ChannelAvatar.svelte';
	import SubscribeButton from '../SubscribeButton.svelte';

	let {
		channel
	}: {
		channel: { authorId: string; subCountText: string; authorThumbnails: Image[]; author: string };
	} = $props();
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
				<span class="text-muted-foreground truncate text-xs">{channel.subCountText}</span>
			{/if}
		</div>
	</a>
	{#key channel.authorId}
		<SubscribeButton authorId={channel.authorId} bell />
	{/key}
</div>
