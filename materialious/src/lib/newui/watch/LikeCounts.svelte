<script lang="ts">
	import ThumbsDown from '@lucide/svelte/icons/thumbs-down';
	import ThumbsUp from '@lucide/svelte/icons/thumbs-up';
	import type { ReturnYTDislikes, VideoPlay } from '#lib/api/model';
	import { cleanNumber } from '#lib/numbers';
	import { Badge } from '#lib/newui/ui/badge/index.js';

	let {
		video,
		returnYTDislikes
	}: { video: VideoPlay; returnYTDislikes?: Promise<ReturnYTDislikes> | null } = $props();
</script>

{#snippet counts(likes: number, dislikes?: number)}
	<Badge variant="secondary" class="h-8 gap-3 px-3 text-sm">
		<span class="flex items-center gap-1.5"><ThumbsUp class="size-4" />{cleanNumber(likes)}</span>
		{#if dislikes !== undefined}
			<span class="flex items-center gap-1.5"
				><ThumbsDown class="size-4" />{cleanNumber(dislikes)}</span
			>
		{/if}
	</Badge>
{/snippet}

{#await returnYTDislikes then ryd}
	{#if ryd}
		{@render counts(ryd.likes, ryd.dislikes)}
	{:else}
		{@render counts(video.likeCount)}
	{/if}
{:catch}
	{@render counts(video.likeCount)}
{/await}
