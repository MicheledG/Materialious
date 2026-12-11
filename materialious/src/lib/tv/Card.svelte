<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import Avatar from './Avatar.svelte';
	import Thumb from './Thumb.svelte';
	import type { TvItem } from './items';

	let {
		item,
		onselect,
		onfocusitem,
		wide = false
	}: {
		item: TvItem;
		onselect: (item: TvItem) => void;
		onfocusitem?: (item: TvItem) => void;
		wide?: boolean;
	} = $props();
</script>

{#if item.kind === 'channel'}
	<button
		class="tv-card tv-card-round"
		onclick={() => onselect(item)}
		onfocus={() => onfocusitem?.(item)}
	>
		<span class="tv-card-round-art">
			{#if item.thumb}
				<Thumb src={item.thumb} className="tv-card-round-img" />
			{:else}
				<Avatar label={item.title} size={200} />
			{/if}
		</span>
		<span class="tv-card-title tv-center">{item.title}</span>
		{#if item.meta}<span class="tv-card-meta tv-center">{item.meta}</span>{/if}
	</button>
{:else}
	<button
		class="tv-card"
		class:tv-card-wide={wide}
		onclick={() => onselect(item)}
		onfocus={() => onfocusitem?.(item)}
	>
		<span class="tv-thumb">
			<Thumb src={item.thumb} className="tv-thumb-img" />
			{#if item.live}
				<span class="tv-badge tv-badge-live">{$_('thumbnail.live')}</span>
			{:else if item.duration}
				<span class="tv-badge">{item.duration}</span>
			{/if}
			{#if item.progress > 0}
				<span class="tv-progress"><span style="width:{Math.round(item.progress * 100)}%"></span></span>
			{/if}
		</span>
		<span class="tv-card-title">{item.title}</span>
		<span class="tv-card-meta">{item.meta}</span>
	</button>
{/if}
