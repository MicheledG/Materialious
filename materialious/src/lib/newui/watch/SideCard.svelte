<script lang="ts">
	import { getBestLandscapeThumbnail, imageHandleCors } from '#lib/images';
	import { cleanNumber, videoLength } from '#lib/numbers';
	import { _ } from '#lib/i18n/index';
	import { resolveWatchHref } from '#lib/paths';
	import type { ThumbnailVideo } from '#lib/thumbnail';
	import { Badge } from '#lib/newui/ui/badge/index.js';
	import * as Card from '#lib/newui/ui/card/index.js';

	let {
		video,
		playlistId = '',
		current = false
	}: { video: ThumbnailVideo; playlistId?: string; current?: boolean } = $props();

	const href = $derived(resolveWatchHref(video.videoId, playlistId));
	const cover = $derived(
		'thumbnail' in video ? video.thumbnail : getBestLandscapeThumbnail(video.videoThumbnails)
	);
	const live = $derived('liveNow' in video && video.liveNow === true);
	const views = $derived(
		'viewCountText' in video && video.viewCountText
			? video.viewCountText
			: 'viewCount' in video && video.viewCount !== undefined
				? cleanNumber(video.viewCount)
				: ''
	);
	const published = $derived(
		'publishedText' in video && !('published' in video) ? (video.publishedText ?? '') : ''
	);
	const meta = $derived([views, published].filter(Boolean).join(' · '));
</script>

<a
	{href}
	class="block min-w-0 rounded-xl focus-visible:ring-ring/50 focus-visible:ring-[3px]! focus-visible:outline-none"
	id={video.videoId}
>
	<!-- Row card in the column beside the player and on a phone; a tile (thumbnail above the text) in the two-column grid of a tablet in portrait. -->
	<Card.Root
		class={['flex-row gap-0 py-0 @2xl:flex-col @4xl:flex-row', current && 'ring-primary ring-2']}
	>
		<div class="relative aspect-video w-2/5 shrink-0 @2xl:w-full @4xl:w-2/5">
			{#await imageHandleCors(cover) then source}
				{#if source}
					<img src={source} alt="" loading="lazy" class="absolute inset-0 size-full object-cover" />
				{/if}
			{/await}
			{#if live}
				<Badge variant="destructive" class="absolute right-1 bottom-1"
					>{$_('newUi.chips.live')}</Badge
				>
			{:else if 'lengthSeconds' in video && video.lengthSeconds}
				<Badge variant="secondary" class="absolute right-1 bottom-1">
					{videoLength(video.lengthSeconds)}
				</Badge>
			{/if}
		</div>
		<div class="flex min-w-0 flex-1 flex-col gap-0.5 p-2">
			<span class="line-clamp-2 text-sm leading-snug font-medium">{video.title}</span>
			<span class="text-muted-foreground truncate text-xs">{video.author}</span>
			{#if meta}<span class="text-muted-foreground line-clamp-2 text-xs">{meta}</span>{/if}
		</div>
	</Card.Root>
</a>
