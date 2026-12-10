<script lang="ts">
	import type { Timestamp } from '#lib/description';
	import { _ } from '#lib/i18n/index';
	import { chapterIndexAt } from '#lib/player/chapters';

	let {
		timestamps,
		currentTime,
		onSeek
	}: { timestamps: Timestamp[]; currentTime: number; onSeek: (time: number) => void } = $props();

	const current = $derived(Math.max(0, chapterIndexAt(timestamps, currentTime)));
</script>

{#if timestamps.length > 0}
	<div class="chapter-row">
		<button
			class="chapter-button small surface-container-highest"
			aria-label={$_('player.chapters')}
			title={$_('player.chapters')}
		>
			<i aria-hidden="true">format_list_bulleted</i>
			<span class="chapter-title">{timestamps[current].title}</span>
			<menu class="no-wrap mobile player-settings" id="chapter-menu" data-ui="#chapter-menu">
				{#each timestamps as chapter, index (chapter)}
					<li
						role="presentation"
						data-ui="#chapter-menu"
						class:selected={index === current}
						onclick={() => onSeek(chapter.time)}
					>
						<span class="chapter-time">{chapter.timePretty}</span>
						<span class="chapter-name">{chapter.title}</span>
					</li>
				{/each}
			</menu>
		</button>
	</div>
{/if}

<style>
	.chapter-row {
		display: flex;
		justify-content: flex-start;
		min-width: 0;
		margin: 0 0 0.25rem;
	}
	.chapter-button {
		max-width: 100%;
		overflow: visible;
	}
	/* Opens above the chip, from its left edge: it sits at the left of the controls. */
	.chapter-button menu.player-settings {
		top: auto !important;
		right: auto !important;
		bottom: 100% !important;
		left: 0 !important;
		transform: none !important;
	}
	.chapter-title {
		min-width: 0;
		max-width: 22rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.chapter-time {
		flex: none;
		min-width: 3.5rem;
		font-variant-numeric: tabular-nums;
		opacity: 0.8;
	}
	.chapter-name {
		min-width: 0;
		white-space: normal;
	}
</style>
