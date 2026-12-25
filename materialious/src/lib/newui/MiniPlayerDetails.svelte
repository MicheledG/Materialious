<script lang="ts">
	import Pause from '@lucide/svelte/icons/pause';
	import Play from '@lucide/svelte/icons/play';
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

	// The player stays mounted beside these details, in the same box.
	let root: HTMLElement | undefined = $state();
	let media: HTMLMediaElement | undefined = $state();
	let paused = $state(false);

	$effect(() => {
		void video.videoId;
		const box = root?.closest('.pip-info');
		if (!box) return;
		const find = () => (media = box.querySelector<HTMLMediaElement>('video, audio') ?? undefined);
		find();
		const observer = new MutationObserver(find);
		observer.observe(box, { childList: true, subtree: true });
		return () => observer.disconnect();
	});

	$effect(() => {
		const element = media;
		if (!element) return;
		const sync = () => (paused = element.paused);
		sync();
		element.addEventListener('play', sync);
		element.addEventListener('pause', sync);
		return () => {
			element.removeEventListener('play', sync);
			element.removeEventListener('pause', sync);
		};
	});

	function toggle() {
		if (!media) return;
		if (media.paused) void media.play().catch(() => {});
		else media.pause();
	}
</script>

<div bind:this={root} data-slot="miniplayer" class="flex min-w-0 items-center gap-2 p-2">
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
	{#if media}
		<Button
			variant="ghost"
			size="icon-sm"
			aria-label={$_(paused ? 'player.controls.play' : 'player.controls.pause')}
			onclick={toggle}
		>
			{#if paused}<Play class="fill-current" />{:else}<Pause class="fill-current" />{/if}
		</Button>
	{/if}
	{#if queue}
		<Button
			variant="ghost"
			size="icon-sm"
			aria-label={$_('playlist.previous')}
			onclick={() => goToPreviousVideo(activePlayer.data.playlistId, true)}
		>
			<SkipBack />
		</Button>
		<Button
			variant="ghost"
			size="icon-sm"
			aria-label={$_('playlist.next')}
			onclick={() => goToNextVideo(video, activePlayer.data.playlistId, false, true)}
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
