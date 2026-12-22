<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { resolve } from '$app/paths';
	import type { VideoPlay } from '#lib/api/model';
	import { dayLabel } from '#lib/dayLabel';
	import { _, locale } from '#lib/i18n/index';
	import { cleanNumber } from '#lib/numbers';
	import { interfaceAutoExpandDesc } from '#lib/store';
	import { Badge } from '#lib/newui/ui/badge/index.js';
	import * as Card from '#lib/newui/ui/card/index.js';
	import * as Collapsible from '#lib/newui/ui/collapsible/index.js';

	let {
		video,
		description,
		onSeek
	}: { video: VideoPlay; description: string; onSeek?: (time: number) => void } = $props();

	const posted = $derived(
		video.published > 0
			? dayLabel(new Date(video.published * 1000), $locale ?? undefined)
			: video.publishedText
	);

	let open = $state($interfaceAutoExpandDesc);

	// The first lines, as plain text, for the collapsed card.
	// A time in the text seeks the player instead of following the link.
	function seekFromText(event: MouseEvent) {
		const link = (event.target as HTMLElement | null)?.closest<HTMLElement>('a[data-seek]');
		if (!link || !onSeek) return;
		event.preventDefault();
		onSeek(Number(link.dataset.seek));
	}

	const preview = $derived(
		typeof DOMParser === 'undefined'
			? ''
			: (new DOMParser().parseFromString(description, 'text/html').body.textContent ?? '').trim()
	);
</script>

<Collapsible.Root bind:open>
	<Card.Root class="gap-0 py-0">
		<Collapsible.Trigger
			class="flex w-full items-center justify-between gap-2 px-4 py-3 text-start text-sm font-medium"
		>
			<span>
				{cleanNumber(video.viewCount)}
				{$_('views')} · {posted}
			</span>
			<ChevronDown class={['size-4 shrink-0 transition-transform', open && 'rotate-180']} />
		</Collapsible.Trigger>
		{#if !open && preview}
			<button
				type="button"
				class="text-muted-foreground px-4 pb-3 text-start text-sm"
				onclick={() => (open = true)}
			>
				<span class="line-clamp-2 break-words">{preview}</span>
				<span class="text-foreground font-medium">{$_('newUi.more')}</span>
			</button>
		{/if}
		<Collapsible.Content>
			<div class="flex flex-col gap-3 px-4 pb-4">
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
				<div
					onclick={seekFromText}
					class="max-h-72 overflow-y-auto text-sm break-words whitespace-pre-line [&_a]:text-primary [&_a]:underline"
				>
					<!-- eslint-disable-next-line svelte/no-at-html-tags -->
					{@html description}
					<!-- Description comes directly from YT so is already sanitized -->
				</div>
				{#if video.keywords && video.keywords.length > 0}
					<div class="flex flex-wrap gap-2">
						{#each video.keywords as keyword (keyword)}
							<Badge
								variant="secondary"
								href={resolve('/(app)/search/[searchQuery]', {
									searchQuery: encodeURIComponent(keyword)
								})}>{keyword}</Badge
							>
						{/each}
					</div>
				{/if}
				<Collapsible.Trigger class="self-start text-sm font-medium">
					{$_('newUi.less')}
				</Collapsible.Trigger>
			</div>
		</Collapsible.Content>
	</Card.Root>
</Collapsible.Root>
