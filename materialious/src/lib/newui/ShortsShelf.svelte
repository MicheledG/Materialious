<script lang="ts">
	import Clapperboard from '@lucide/svelte/icons/clapperboard';
	import { resolve } from '$app/paths';
	import { getBestLandscapeThumbnail, imageHandleCors } from '#lib/images';
	import { _ } from '#lib/i18n/index';
	import { cleanNumber } from '#lib/numbers';
	import { shelvedShorts } from '#lib/shorts/store';
	import * as Card from '#lib/newui/ui/card/index.js';
	import type { ThumbnailVideo } from '#lib/thumbnail';
</script>

{#if $shelvedShorts.length > 0}
	<section data-slot="shorts-shelf" class="flex flex-col gap-2">
		<h2 class="flex items-center gap-2 text-base font-semibold">
			<Clapperboard class="size-5" />
			{$_('shorts.title')}
		</h2>
		<div class="flex gap-3 overflow-x-auto p-1 [scrollbar-width:none]">
			{#each $shelvedShorts as short (short.videoId)}
				{@const video = short as ThumbnailVideo}
				<a
					href="{resolve('/(app)/shorts')}?v={video.videoId}"
					class="focus-visible:ring-ring/50 block w-36 shrink-0 rounded-xl focus-visible:ring-[3px]! focus-visible:outline-none"
				>
					<Card.Root class="h-full gap-0 overflow-hidden py-0">
						<div class="bg-muted relative aspect-[9/16] w-full">
							{#await imageHandleCors('thumbnail' in video ? video.thumbnail : getBestLandscapeThumbnail(video.videoThumbnails)) then source}
								{#if source}
									<img src={source} alt="" loading="lazy" class="size-full object-cover" />
								{/if}
							{/await}
						</div>
						<Card.Header class="gap-1 p-2">
							<Card.Title class="line-clamp-2 text-sm leading-snug">{video.title}</Card.Title>
							{#if 'viewCountText' in video && video.viewCountText}
								<Card.Description class="truncate text-xs">{video.viewCountText}</Card.Description>
							{:else if 'viewCount' in video && video.viewCount !== undefined}
								<Card.Description class="truncate text-xs"
									>{cleanNumber(video.viewCount)}</Card.Description
								>
							{/if}
						</Card.Header>
					</Card.Root>
				</a>
			{/each}
		</div>
	</section>
{/if}
