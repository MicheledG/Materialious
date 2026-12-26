<script lang="ts">
	import MessageSquareText from '@lucide/svelte/icons/message-square-text';
	import Share2 from '@lucide/svelte/icons/share-2';
	import ThumbsUp from '@lucide/svelte/icons/thumbs-up';
	import { onMount } from 'svelte';
	import { getComments } from '#lib/api/index';
	import type { Comments } from '#lib/api/model';
	import { addToast } from '#lib/components/Toast.svelte';
	import { shareURL } from '#lib/download';
	import { _ } from '#lib/i18n/index';
	import { canLike, ensureLikedIds, likedIds, toggleLike } from '#lib/liked';
	import { cleanNumber } from '#lib/numbers';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Sheet from '#lib/newui/ui/sheet/index.js';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';
	import { inview } from './inview';
	import LoadError from './LoadError.svelte';
	import VideoMenu from './VideoMenu.svelte';
	import CommentRow from './watch/CommentRow.svelte';

	let {
		videoId,
		authorId,
		title,
		likeCount = 0,
		onseek
	}: {
		videoId: string;
		authorId?: string;
		title: string;
		likeCount?: number;
		onseek: (time: number) => void;
	} = $props();

	const liked = $derived($likedIds.has(videoId));
	let working = $state(false);
	let open = $state(false);
	let comments = $state<Comments | undefined>();
	let failed = $state(false);

	onMount(() => void ensureLikedIds());

	async function like() {
		if (working) return;
		working = true;
		try {
			await toggleLike({ videoId, title, authorId: authorId ?? '' });
		} catch {
			addToast({ data: { text: $_('newUi.likeFailed'), icon: 'error' } });
		}
		working = false;
	}

	$effect(() => {
		if (!open || comments || failed) return;
		getComments(videoId, { sort_by: 'top' })
			.then((found) => (comments = found))
			.catch(() => (failed = true));
	});

	let loadingMore = false;
	let moreFailed = $state(false);
	async function more() {
		if (loadingMore || !comments?.continuation) return;
		// The YouTube.js source pages through its own function; its `continuation` is only a marker.
		loadingMore = true;
		moreFailed = false;
		try {
			const next = comments.getContinuation
				? await comments.getContinuation()
				: await getComments(videoId, { continuation: comments.continuation, sort_by: 'top' });
			comments = { ...next, comments: [...comments.comments, ...next.comments] };
		} catch {
			moreFailed = true;
		}
		loadingMore = false;
	}
</script>

{#snippet action(
	label: string,
	icon: typeof ThumbsUp,
	onclick: () => void,
	caption = '',
	on = false
)}
	{@const Icon = icon}
	<div class="flex flex-col items-center">
		<Button
			variant="ghost"
			size="icon"
			class="rounded-full! bg-black/40 text-white hover:bg-black/60 hover:text-white"
			aria-label={label}
			aria-pressed={on || undefined}
			{onclick}
		>
			<Icon class={['size-6', on && 'fill-current']} />
		</Button>
		{#if caption}<span class="text-xs text-white">{caption}</span>{/if}
	</div>
{/snippet}

<div data-slot="shorts-actions" class="flex flex-col items-center gap-3">
	{#if canLike()}
		{@render action(
			$_(liked ? 'newUi.unlike' : 'newUi.like'),
			ThumbsUp,
			() => void like(),
			likeCount > 0 ? cleanNumber(likeCount) : '',
			liked
		)}
	{/if}
	{@render action($_('tv.comments'), MessageSquareText, () => (open = true))}
	{@render action(
		$_('player.share.title'),
		Share2,
		() => void shareURL(`https://www.youtube.com/shorts/${encodeURIComponent(videoId)}`)
	)}
	<VideoMenu
		{videoId}
		{authorId}
		{title}
		class="rounded-full! bg-black/40 text-white hover:bg-black/60 hover:text-white"
	/>
</div>

<Sheet.Root bind:open>
	<Sheet.Content side="bottom" class="mx-auto h-[70svh]! max-w-xl rounded-t-xl">
		<Sheet.Header>
			<Sheet.Title>{$_('tv.comments')}</Sheet.Title>
		</Sheet.Header>
		<div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4">
			{#if failed}
				<LoadError onretry={() => (failed = false)} />
			{:else if !comments}
				<div class="flex justify-center py-8"><Spinner /></div>
			{:else if comments.comments.length === 0}
				<p class="text-muted-foreground text-sm">{$_('tv.noComments')}</p>
			{:else}
				{#each comments.comments as comment (comment)}
					<CommentRow
						{comment}
						{videoId}
						onTimestampClick={(time) => {
							open = false;
							onseek(time);
						}}
					/>
				{/each}
				{#if moreFailed}
					<LoadError onretry={() => void more()} />
				{:else if comments.continuation}
					{#key comments.comments.length}
						<div class="flex justify-center py-4" use:inview={more}><Spinner /></div>
					{/key}
				{/if}
			{/if}
		</div>
	</Sheet.Content>
</Sheet.Root>
