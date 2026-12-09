<script lang="ts">
	import Repeat from '@lucide/svelte/icons/repeat';
	import Shuffle from '@lucide/svelte/icons/shuffle';
	import SkipBack from '@lucide/svelte/icons/skip-back';
	import SkipForward from '@lucide/svelte/icons/skip-forward';
	import { resolve } from '$app/paths';
	import type { PlaylistPage, PlaylistPageVideo, VideoPlay } from '#lib/api/model';
	import { isItemFiltered } from '#lib/filtering/index';
	import { _ } from '#lib/i18n/index';
	import { cleanNumber } from '#lib/numbers';
	import { goToNextVideo, goToPreviousVideo } from '#lib/player/index';
	import { filterContentListStore, playlistSettingsStore } from '#lib/store';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Card from '#lib/newui/ui/card/index.js';
	import ActionTip from './ActionTip.svelte';
	import SideCard from './SideCard.svelte';

	let {
		video,
		playlist
	}: {
		video: VideoPlay;
		playlist?: { videos: PlaylistPageVideo[]; info: PlaylistPage };
	} = $props();

	let loopPlaylist = $state(false);
	let shufflePlaylist = $state(false);

	$effect(() => {
		const id = playlist?.info.playlistId;
		if (!id) return;
		return playlistSettingsStore.subscribe((settings) => {
			if (id in settings) {
				loopPlaylist = settings[id].loop;
				shufflePlaylist = settings[id].shuffle;
			}
		});
	});

	function saveSettings(id: string) {
		playlistSettingsStore.set({ [id]: { loop: loopPlaylist, shuffle: shufflePlaylist } });
	}
</script>

{#if playlist}
	{@const id = playlist.info.playlistId}
	<Card.Root class="gap-0 py-0">
		<div class="flex flex-col gap-1 p-3">
			<span class="text-sm font-medium">{playlist.info.title}</span>
			<span class="text-muted-foreground text-xs">
				{cleanNumber(playlist.info.viewCount)}
				{$_('views')} · {playlist.info.videoCount}
				{$_('videos')}
			</span>
			{#if playlist.info.authorId}
				<a
					class="text-muted-foreground text-xs"
					href={resolve('/(app)/channel/[slug]', { slug: playlist.info.authorId })}
				>
					{playlist.info.author}
				</a>
			{:else}
				<span class="text-muted-foreground text-xs">{playlist.info.author}</span>
			{/if}
			<div class="mt-1 flex flex-wrap gap-2">
				<ActionTip label={$_('playlist.previous')}>
					{#snippet trigger({ props })}
						<Button
							{...props}
							variant="secondary"
							size="icon-sm"
							aria-label={$_('playlist.previous')}
							onclick={() => goToPreviousVideo(id)}
						>
							<SkipBack />
						</Button>
					{/snippet}
				</ActionTip>
				<ActionTip label={$_('playlist.loopPlaylist')}>
					{#snippet trigger({ props })}
						<Button
							{...props}
							variant={loopPlaylist ? 'default' : 'secondary'}
							size="icon-sm"
							aria-label={$_('playlist.loopPlaylist')}
							aria-pressed={loopPlaylist}
							onclick={() => {
								loopPlaylist = !loopPlaylist;
								saveSettings(id);
							}}
						>
							<Repeat />
						</Button>
					{/snippet}
				</ActionTip>
				<ActionTip label={$_('playlist.shuffleVideos')}>
					{#snippet trigger({ props })}
						<Button
							{...props}
							variant={shufflePlaylist ? 'default' : 'secondary'}
							size="icon-sm"
							aria-label={$_('playlist.shuffleVideos')}
							aria-pressed={shufflePlaylist}
							onclick={() => {
								shufflePlaylist = !shufflePlaylist;
								saveSettings(id);
							}}
						>
							<Shuffle />
						</Button>
					{/snippet}
				</ActionTip>
				<ActionTip label={$_('playlist.next')}>
					{#snippet trigger({ props })}
						<Button
							{...props}
							variant="secondary"
							size="icon-sm"
							aria-label={$_('playlist.next')}
							onclick={() => goToNextVideo(video, id)}
						>
							<SkipForward />
						</Button>
					{/snippet}
				</ActionTip>
			</div>
		</div>
	</Card.Root>
	<div id="playlist" class="relative flex max-h-[70vh] flex-col gap-3 overflow-y-auto">
		{#each playlist.videos as playlistVideo, index (index)}
			<SideCard
				video={playlistVideo}
				playlistId={id}
				current={playlistVideo.videoId === video.videoId}
			/>
		{/each}
	</div>
{:else if video.recommendedVideos}
	{#key $filterContentListStore?.length}
		{#each video.recommendedVideos as recommended (recommended.videoId)}
			{#if !isItemFiltered(recommended)}
				<SideCard video={recommended} />
			{/if}
		{/each}
	{/key}
{/if}
