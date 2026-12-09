<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import type { Timestamp } from '#lib/description';
	import { getBestThumbnail, imageHandleCors } from '#lib/images';
	import type { Image } from '#lib/api/model';
	import { _ } from '#lib/i18n/index';
	import { interfaceAutoExpandChapters } from '#lib/store';
	import { Badge } from '#lib/newui/ui/badge/index.js';
	import * as Card from '#lib/newui/ui/card/index.js';
	import * as Collapsible from '#lib/newui/ui/collapsible/index.js';

	let {
		timestamps,
		thumbnails,
		currentTime,
		onSeek
	}: {
		timestamps: Timestamp[];
		thumbnails: Image[];
		currentTime: number;
		onSeek: (time: number) => void;
	} = $props();

	let open = $state($interfaceAutoExpandChapters);
	const cover = $derived(getBestThumbnail(thumbnails) as string);
</script>

<Collapsible.Root bind:open>
	<Card.Root class="gap-0 py-0">
		<Collapsible.Trigger
			class="flex w-full items-center justify-between gap-2 px-4 py-3 text-start text-sm font-medium"
		>
			<span>{$_('player.chapters')}</span>
			<ChevronDown class={['size-4 shrink-0 transition-transform', open && 'rotate-180']} />
		</Collapsible.Trigger>
		<Collapsible.Content>
			<div class="flex max-h-80 flex-col gap-1 overflow-y-auto px-2 pb-2">
				{#each timestamps as timestamp (timestamp)}
					{@const current =
						currentTime >= timestamp.time &&
						(currentTime <= timestamp.endTime || timestamp.endTime === -1)}
					<button
						type="button"
						class="hover:bg-muted flex items-center gap-3 rounded-md p-2 text-start"
						onclick={() => onSeek(timestamp.time)}
					>
						<span class="bg-muted relative aspect-video w-24 shrink-0 overflow-hidden rounded-md">
							{#await imageHandleCors(cover) then source}
								{#if source}
									<img src={source} alt="" loading="lazy" class="size-full object-cover" />
								{/if}
							{/await}
						</span>
						<span class="flex min-w-0 flex-col items-start gap-1">
							<span class="text-sm break-words whitespace-pre-line">{timestamp.title}</span>
							<Badge variant={current ? 'default' : 'secondary'}>{timestamp.timePretty}</Badge>
						</span>
					</button>
				{/each}
			</div>
		</Collapsible.Content>
	</Card.Root>
</Collapsible.Root>
