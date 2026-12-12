<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import ThumbsUp from '@lucide/svelte/icons/thumbs-up';
	import { resolve } from '$app/paths';
	import { getComments } from '#lib/api/index';
	import type { Comment, Comments } from '#lib/api/model';
	import { extractActualLink, getTimestampFromUrl } from '#lib/description';
	import { _ } from '#lib/i18n/index';
	import { numberWithCommas } from '#lib/numbers';
	import { resolveChannelPath } from '#lib/paths';
	import { invidiousInstanceStore } from '#lib/store';
	import { Button } from '#lib/newui/ui/button/index.js';
	import ChannelAvatar from '../ChannelAvatar.svelte';
	import CommentRow from './CommentRow.svelte';

	interface Props {
		comment: Comment;
		videoId: string;
		isReply?: boolean;
		onTimestampClick?: (time: number) => void;
	}

	let { comment, videoId, isReply = false, onTimestampClick }: Props = $props();

	let replies: Comments | undefined = $state(undefined);
	const replyText = $derived((comment.replies?.replyCount ?? 0) > 1 ? $_('replies') : $_('reply'));

	async function loadReplies(continuation: string) {
		if (comment?.getReplies) {
			replies = await comment.getReplies();
		} else {
			try {
				replies = await getComments(videoId, { continuation, sort_by: 'top' });
			} catch {
				// Continue regardless of error
			}
		}
	}

	function parseComment(html: string): string {
		const doc = new DOMParser().parseFromString(html, 'text/html');

		doc.querySelectorAll('a').forEach((link) => {
			const href = link.getAttribute('href');
			if (!href) return;

			const realHref = extractActualLink(href);
			const dataOnClick = link.getAttribute('data-onclick');

			if (dataOnClick === 'jump_to_time' || (realHref && realHref.includes('t='))) {
				const match = realHref?.match(/t=(\d+)/);
				const timestamp = match ? match[1] : '';
				link.setAttribute(
					'href',
					`${resolve('/(app)/watch/[slug]', { slug: videoId })}?time=${timestamp}`
				);
				link.removeAttribute('data-onclick');
				link.setAttribute('data-sveltekit-preload-data', 'false');
			} else {
				link.setAttribute('href', realHref);
				link.setAttribute('target', '_blank');
				link.setAttribute('referrerpolicy', 'no-referrer');
			}
		});

		// Invidious comment HTML can contain root-relative custom emoji URLs
		// (for example /ggpht/...). Resolve them against Invidious, not the frontend.
		if ($invidiousInstanceStore) {
			doc.querySelectorAll('img[src^="/"]').forEach((image) => {
				const src = image.getAttribute('src');
				if (src) image.setAttribute('src', new URL(src, `${$invidiousInstanceStore}/`).href);
			});
		}

		return doc.documentElement.outerHTML;
	}

	function handleCommentClick(event: MouseEvent) {
		const target = event.target;
		if (!(target instanceof Element)) return;
		const anchor = target.closest('a');
		if (!anchor) return;
		const timestamp = getTimestampFromUrl(anchor.href, location.href);
		if (timestamp === null) return;

		event.preventDefault();
		onTimestampClick?.(timestamp);
	}
</script>

<div class="flex min-w-0 gap-3">
	<ChannelAvatar
		label={comment.author}
		thumbnails={comment.authorThumbnails}
		size={isReply ? 'sm' : 'default'}
	/>
	<div class="flex min-w-0 flex-1 flex-col gap-1">
		<div class="flex flex-wrap items-center gap-2 text-xs">
			<a
				href={resolveChannelPath(comment.authorId)}
				class={[
					'pointer-coarse:-m-3 pointer-coarse:p-3 text-sm font-medium',
					comment.authorIsChannelOwner && 'text-primary'
				]}
			>
				{comment.author}
			</a>
			<span class="text-muted-foreground">{comment.publishedText}</span>
		</div>
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		<div
			class="text-sm break-words whitespace-pre-line [&_a]:text-primary [&_a]:underline"
			onclick={handleCommentClick}
		>
			<!-- eslint-disable-next-line svelte/no-at-html-tags -->
			{@html parseComment(comment.contentHtml)}
			<!-- Comment comes directly from YT so is already sanitized -->
		</div>
		<div class="text-muted-foreground flex flex-wrap items-center gap-3 text-xs">
			<span class="flex items-center gap-1">
				<ThumbsUp class="size-3.5" />
				{numberWithCommas(comment.likeCount)}
			</span>
			{#if comment.replies && !replies}
				<Button
					variant="ghost"
					size="xs"
					onclick={() => loadReplies(comment.replies?.continuation ?? '')}
				>
					<ChevronDown />
					{comment.replies.replyCount}
					{replyText}
				</Button>
			{:else if replies}
				<Button variant="ghost" size="xs" onclick={() => (replies = undefined)}>
					<ChevronUp />
					{comment.replies?.replyCount}
					{replyText}
				</Button>
			{/if}
		</div>
		{#if replies}
			<div class="mt-2 flex flex-col gap-4">
				{#each replies.comments as reply (reply)}
					<CommentRow comment={reply} {videoId} isReply={true} {onTimestampClick} />
				{/each}
			</div>
		{/if}
	</div>
</div>
