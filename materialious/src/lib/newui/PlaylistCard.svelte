<script lang="ts">
	import { resolve } from '$app/paths';
	import { getBestThumbnail, imageHandleCors } from '#lib/images';
	import { _ } from '#lib/i18n/index';
	import type { Playlist, PlaylistPage } from '#lib/api/model';
	import { Badge } from '#lib/newui/ui/badge/index.js';
	import * as Card from '#lib/newui/ui/card/index.js';

	let { playlist, horizontal = false }: { playlist: Playlist | PlaylistPage; horizontal?: boolean } =
		$props();

	const cover = $derived(
		playlist.videos?.length
			? getBestThumbnail(playlist.videos[0].videoThumbnails, 9999, 9999)
			: playlist.playlistThumbnail
	);
</script>

<a
	href={resolve('/(app)/playlist/[slug]', { slug: playlist.playlistId })}
	class="block h-full min-w-0 rounded-xl focus-visible:ring-ring/50 focus-visible:ring-[3px]! focus-visible:outline-none"
>
	<Card.Root class={['h-full gap-0 overflow-hidden py-0', horizontal && 'sm:flex-row']}>
		<div class={['bg-muted relative aspect-video w-full', horizontal && 'sm:w-72 sm:shrink-0']}>
			{#await imageHandleCors(cover) then source}
				{#if source}
					<img src={source} alt="" loading="lazy" class="size-full object-cover" />
				{/if}
			{/await}
			<Badge variant="secondary" class="absolute right-2 bottom-2">
				{playlist.videoCount}
				{$_('videos')}
			</Badge>
		</div>
		<Card.Header class="gap-1 px-3 py-3">
			<Card.Title class="line-clamp-2 text-sm leading-snug">{playlist.title}</Card.Title>
			{#if playlist.author}
				<Card.Description class="truncate text-xs">{playlist.author}</Card.Description>
			{/if}
		</Card.Header>
	</Card.Root>
</a>
