<script lang="ts">
	import { resolve } from '$app/paths';
	import { getBestThumbnail, imageHandleCors } from '#lib/images';
	import { _ } from '#lib/i18n/index';
	import type { Playlist, PlaylistPage } from '#lib/api/model';
	import { Badge } from '#lib/newui/ui/badge/index.js';
	import * as Card from '#lib/newui/ui/card/index.js';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as DropdownMenu from '#lib/newui/ui/dropdown-menu/index.js';
	import EllipsisVertical from '@lucide/svelte/icons/ellipsis-vertical';
	import Trash2 from '@lucide/svelte/icons/trash-2';

	let {
		playlist,
		horizontal = false,
		source,
		onDelete
	}: {
		playlist: Playlist | PlaylistPage;
		horizontal?: boolean;
		/** Where the playlist is kept, when the list mixes more than one place. */
		source?: string;
		/** Adds the card's menu with Delete. */
		onDelete?: () => void;
	} = $props();

	const meta = $derived([playlist.author, source].filter(Boolean).join(' · '));

	const cover = $derived(
		playlist.videos?.length
			? getBestThumbnail(playlist.videos[0].videoThumbnails, 9999, 9999)
			: playlist.playlistThumbnail
	);
</script>

<div class="relative h-full min-w-0">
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
			<Card.Header class={['gap-1 py-3 ps-3', onDelete ? 'pe-11' : 'pe-3']}>
				<Card.Title class="line-clamp-2 text-sm leading-snug">{playlist.title}</Card.Title>
				{#if meta}
					<Card.Description class="truncate text-xs">{meta}</Card.Description>
				{/if}
			</Card.Header>
		</Card.Root>
	</a>
	{#if onDelete}
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button
						{...props}
						variant="ghost"
						size="icon-sm"
						class="absolute right-1 bottom-2"
						aria-label={`${$_('newUi.more')}: ${playlist.title}`}
					>
						<EllipsisVertical />
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content align="end" class="min-w-40">
				<DropdownMenu.Item variant="destructive" onSelect={onDelete}>
					<Trash2 />
					{$_('newUi.delete')}
				</DropdownMenu.Item>
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	{/if}
</div>
