<script lang="ts">
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import type { VideoBase } from '#lib/api/model';
	import { getBestLandscapeThumbnail, imageHandleCors } from '#lib/images';
	import { _ } from '#lib/i18n/index';
	import { videoLength } from '#lib/numbers';
	import { resolveWatchHref } from '#lib/paths';
	import { Button } from '#lib/newui/ui/button/index.js';

	let { videos, onReplay }: { videos: VideoBase[]; onReplay: () => void } = $props();

	// Two cards fit under the button in a phone's player, four and six in a wider one.
	const shown = $derived(videos.slice(0, 6));
	const reveal = (index: number) =>
		index < 2 ? 'flex' : index < 4 ? 'hidden @md:flex' : 'hidden @lg:flex';
</script>

<!-- A click on the end screen is not a click on the video underneath. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
	data-slot="end-screen"
	class="@container absolute inset-0 flex flex-col items-center justify-center gap-3 overflow-hidden p-3"
	style="z-index: 19; background-color: rgb(0 0 0 / 0.88); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); color: #fff"
	onclick={(event) => event.stopPropagation()}
>
	<Button variant="secondary" onclick={onReplay}>
		<RotateCcw />{$_('player.replay')}
	</Button>
	{#if shown.length > 0}
		<div class="grid w-full max-w-3xl grid-cols-2 gap-3 @lg:grid-cols-3">
			{#each shown as video, index (video.videoId)}
				<a
					href={resolveWatchHref(video.videoId, '')}
					class={[
						'focus-visible:ring-ring/50 min-w-0 flex-col gap-1 rounded-md focus-visible:ring-[3px] focus-visible:outline-none',
						reveal(index)
					]}
				>
					<span class="relative block aspect-video w-full overflow-hidden rounded-md bg-white/10">
						{#await imageHandleCors(getBestLandscapeThumbnail(video.videoThumbnails)) then source}
							<img src={source} alt="" loading="lazy" class="size-full object-cover" />
						{/await}
						{#if video.lengthSeconds > 0}
							<span
								class="absolute end-1 bottom-1 rounded bg-black/80 px-1 text-xs font-medium text-white"
								>{videoLength(video.lengthSeconds)}</span
							>
						{/if}
					</span>
					<span class="line-clamp-2 text-xs leading-snug font-medium">{video.title}</span>
				</a>
			{/each}
		</div>
	{/if}
</div>
