<script lang="ts">
	import { resolveWatchHref } from '#lib/paths';
	import { getBestLandscapeThumbnail, imageHandleCors } from '#lib/images';
	import { cleanNumber, videoLength } from '#lib/numbers';
	import { relativeTimestamp } from '#lib/time';
	import { _ } from '#lib/i18n/index';
	import { Badge } from '#lib/newui/ui/badge/index.js';
	import * as Card from '#lib/newui/ui/card/index.js';
	import type { ThumbnailVideo } from '#lib/thumbnail';

	let { video }: { video: ThumbnailVideo } = $props();

	const href = $derived(resolveWatchHref(video.videoId, ''));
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
		'published' in video && video.published
			? relativeTimestamp(
					typeof video.published === 'string'
						? new Date(video.published).getTime()
						: video.published * 1000,
					false
				)
			: ''
	);
	const meta = $derived([views, published].filter(Boolean).join(' · '));
</script>

<a {href} class="block h-full min-w-0">
	<Card.Root class="h-full gap-0 overflow-hidden py-0">
		<div class="relative aspect-video w-full">
			{#await imageHandleCors(cover) then source}
				{#if source}
					<img src={source} alt="" loading="lazy" class="size-full object-cover" />
				{/if}
			{/await}
			{#if live}
				<Badge variant="destructive" class="absolute right-2 bottom-2"
					>{$_('newUi.chips.live')}</Badge
				>
			{:else if 'lengthSeconds' in video && video.lengthSeconds}
				<Badge variant="secondary" class="absolute right-2 bottom-2">
					{videoLength(video.lengthSeconds)}
				</Badge>
			{/if}
		</div>
		<Card.Header class="gap-1 px-3 py-3">
			<Card.Title class="line-clamp-2 text-sm leading-snug">{video.title}</Card.Title>
			<Card.Description class="truncate text-xs">{video.author}</Card.Description>
			{#if meta}<Card.Description class="truncate text-xs">{meta}</Card.Description>{/if}
		</Card.Header>
	</Card.Root>
</a>
