<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import X from '@lucide/svelte/icons/x';
	import { _ } from '#lib/i18n/index';
	import { imageHandleCors } from '#lib/images';
	import { resolveWatchHref } from '#lib/paths';
	import { playerState, videoQueueStore } from '#lib/store';
	import { removeVideoFromQueue } from '#lib/stores/videoQueue';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Item from '#lib/newui/ui/item/index.js';
	import { ScrollArea } from '#lib/newui/ui/scroll-area/index.js';
	import * as Sheet from '#lib/newui/ui/sheet/index.js';

	interface Props {
		open: boolean;
		onOpenChange: (open: boolean) => void;
	}

	let { open, onOpenChange }: Props = $props();

	function moveVideo(videoId: string, direction: -1 | 1) {
		videoQueueStore.update((queue) => {
			const index = queue.findIndex((video) => video.videoId === videoId);
			const target = index + direction;
			if (index < 0 || target < 0 || target >= queue.length) return queue;
			const reordered = [...queue];
			[reordered[index], reordered[target]] = [reordered[target], reordered[index]];
			return reordered;
		});
	}

	// Playing a queued video takes it off the queue, as it does in the old panel.
	function play(videoId: string) {
		removeVideoFromQueue(videoId);
		playerState.set(undefined);
		onOpenChange(false);
	}
</script>

<Sheet.Root {open} {onOpenChange}>
	<Sheet.Content side="right" class="data-[side=right]:w-full gap-0 sm:max-w-md">
		<Sheet.Header>
			<Sheet.Title class="pe-8">{$_('queue.header')}</Sheet.Title>
		</Sheet.Header>
		{#if $videoQueueStore.length === 0}
			<p class="text-muted-foreground px-4">{$_('queue.empty')}</p>
		{:else}
			<ScrollArea class="h-0 flex-1 px-4">
				<Item.Group class="gap-2 pb-4">
					{#each $videoQueueStore as video, index (video.videoId)}
						<Item.Root variant="outline" size="sm">
							<a
								href={resolveWatchHref(video.videoId)}
								class="flex w-full min-w-0 items-center gap-2.5"
								onclick={() => play(video.videoId)}
							>
								<Item.Media class="aspect-video h-auto w-1/3 max-w-32">
									{#await imageHandleCors(video.thumbnail || `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`) then source}
										{#if source}
											<img src={source} alt="" loading="lazy" class="size-full object-cover" />
										{/if}
									{/await}
								</Item.Media>
								<Item.Content class="min-w-0">
									<Item.Title class="line-clamp-2">{video.title}</Item.Title>
									<Item.Description class="truncate">{video.author}</Item.Description>
								</Item.Content>
							</a>
							<Item.Actions class="w-full justify-end">
								<Button
									variant="ghost"
									size="icon-sm"
									disabled={index === 0}
									aria-label={$_('queue.moveUp')}
									onclick={() => moveVideo(video.videoId, -1)}
								>
									<ChevronUp />
								</Button>
								<Button
									variant="ghost"
									size="icon-sm"
									disabled={index === $videoQueueStore.length - 1}
									aria-label={$_('queue.moveDown')}
									onclick={() => moveVideo(video.videoId, 1)}
								>
									<ChevronDown />
								</Button>
								<Button
									variant="ghost"
									size="icon-sm"
									aria-label={$_('queue.remove')}
									onclick={() => removeVideoFromQueue(video.videoId)}
								>
									<X />
								</Button>
							</Item.Actions>
						</Item.Root>
					{/each}
				</Item.Group>
			</ScrollArea>
		{/if}
	</Sheet.Content>
</Sheet.Root>
