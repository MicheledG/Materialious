<script lang="ts">
	import ThumbsDown from '@lucide/svelte/icons/thumbs-down';
	import ThumbsUp from '@lucide/svelte/icons/thumbs-up';
	import { onMount } from 'svelte';
	import type { ReturnYTDislikes, VideoPlay } from '#lib/api/model';
	import { addToast } from '#lib/components/Toast.svelte';
	import { _ } from '#lib/i18n/index';
	import { canLike, ensureLikedIds, likedIds, toggleLike } from '#lib/liked';
	import { cleanNumber } from '#lib/numbers';
	import { Button } from '#lib/newui/ui/button/index.js';
	import ActionTip from './ActionTip.svelte';

	// Likes and dislikes in one segmented control. Only the like can be pressed: there is
	// nowhere to send a dislike, whose count is Return YouTube Dislike's.
	let {
		video,
		returnYTDislikes
	}: { video: VideoPlay; returnYTDislikes?: Promise<ReturnYTDislikes> | null } = $props();

	let working = $state(false);
	let counts = $state<ReturnYTDislikes>();
	const liked = $derived($likedIds.has(video.videoId));
	const likes = $derived(cleanNumber(counts?.likes ?? video.likeCount));

	$effect(() => {
		const request = returnYTDislikes;
		counts = undefined;
		request?.then(
			(value) => {
				if (request === returnYTDislikes) counts = value;
			},
			() => {}
		);
	});

	onMount(() => void ensureLikedIds());

	async function toggle() {
		if (working) return;
		working = true;
		try {
			await toggleLike({ videoId: video.videoId, title: video.title, authorId: video.authorId });
		} catch {
			addToast({ data: { text: $_('newUi.likeFailed'), icon: 'error' } });
		}
		working = false;
	}
</script>

<div
	data-slot="like-counts"
	class="bg-secondary text-secondary-foreground flex shrink-0 items-center rounded-md text-sm font-medium"
>
	{#if canLike()}
		<ActionTip label={$_(liked ? 'newUi.unlike' : 'newUi.like')}>
			{#snippet trigger({ props })}
				<Button
					{...props}
					variant={liked ? 'default' : 'secondary'}
					class={['min-h-11 px-3', counts && 'rounded-e-none']}
					aria-label={`${$_(liked ? 'newUi.unlike' : 'newUi.like')} ${likes}`}
					aria-pressed={liked}
					disabled={working}
					onclick={toggle}
				>
					<ThumbsUp class={liked ? 'fill-current' : ''} />
					{likes}
				</Button>
			{/snippet}
		</ActionTip>
	{:else}
		<span class="min-h-11 flex items-center gap-1.5 px-3"><ThumbsUp class="size-4" />{likes}</span>
	{/if}
	{#if counts}
		<span class="bg-foreground/15 h-6 w-px" aria-hidden="true"></span>
		<span class="min-h-11 flex items-center gap-1.5 px-3">
			<ThumbsDown class="size-4" aria-hidden="true" />{cleanNumber(counts.dislikes)}
		</span>
	{/if}
</div>
