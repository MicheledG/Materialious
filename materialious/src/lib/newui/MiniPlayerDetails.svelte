<script lang="ts">
	import SkipBack from '@lucide/svelte/icons/skip-back';
	import SkipForward from '@lucide/svelte/icons/skip-forward';
	import X from '@lucide/svelte/icons/x';
	import { _ } from '#lib/i18n/index';
	import { resolveWatchPath } from '#lib/paths';
	import { goToNextVideo, goToPreviousVideo } from '#lib/player/index';
	import { playerState, videoQueueStore, type PlayerState } from '#lib/store';
	import { Button } from '#lib/newui/ui/button/index.js';
	import ChannelAvatar from './ChannelAvatar.svelte';

	let { activePlayer }: { activePlayer: PlayerState } = $props();

	const video = $derived(activePlayer.data.video);
	const queue = $derived(Boolean(activePlayer.data.playlistId) || $videoQueueStore.length > 0);
</script>

<div data-slot="miniplayer" class="flex min-w-0 items-center gap-2 p-2">
	<ChannelAvatar
		label={video.author}
		thumbnails={video.authorThumbnails}
		channelId={video.authorId}
		size="sm"
	/>
	<a
		class="focus-visible:ring-ring/50 min-w-0 flex-1 rounded-md text-sm leading-tight focus-visible:ring-[3px]! focus-visible:outline-none"
		href={resolveWatchPath(video.videoId, activePlayer.data.playlistId ?? undefined)}
	>
		<span class="line-clamp-2 font-medium">{video.title}</span>
		<span class="text-muted-foreground block truncate text-xs">{video.author}</span>
	</a>
	{#if queue}
		<Button
			variant="ghost"
			size="icon-sm"
			aria-label={$_('playlist.previous')}
			onclick={() => goToPreviousVideo(activePlayer.data.playlistId)}
		>
			<SkipBack />
		</Button>
		<Button
			variant="ghost"
			size="icon-sm"
			aria-label={$_('playlist.next')}
			onclick={() => goToNextVideo(video, activePlayer.data.playlistId)}
		>
			<SkipForward />
		</Button>
	{/if}
	<Button
		variant="ghost"
		size="icon-sm"
		aria-label={$_('cancel')}
		onclick={() => playerState.set(undefined)}
	>
		<X />
	</Button>
</div>
