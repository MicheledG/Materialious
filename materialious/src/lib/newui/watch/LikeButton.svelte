<script lang="ts">
	import ThumbsUp from '@lucide/svelte/icons/thumbs-up';
	import { onMount } from 'svelte';
	import type { VideoPlay } from '#lib/api/model';
	import { addToast } from '#lib/components/Toast.svelte';
	import { _ } from '#lib/i18n/index';
	import { canLike, ensureLikedIds, likedIds, toggleLike } from '#lib/liked';
	import { Button } from '#lib/newui/ui/button/index.js';
	import ActionTip from './ActionTip.svelte';

	let { video }: { video: VideoPlay } = $props();

	let working = $state(false);
	const liked = $derived($likedIds.has(video.videoId));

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

{#if canLike()}
	<ActionTip label={$_(liked ? 'newUi.unlike' : 'newUi.like')}>
		{#snippet trigger({ props })}
			<Button
				{...props}
				variant={liked ? 'default' : 'secondary'}
				size="icon"
				aria-label={$_(liked ? 'newUi.unlike' : 'newUi.like')}
				aria-pressed={liked}
				disabled={working}
				onclick={toggle}
			>
				<ThumbsUp class={liked ? 'fill-current' : ''} />
			</Button>
		{/snippet}
	</ActionTip>
{/if}
