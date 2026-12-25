<script lang="ts">
	import Card from './Card.svelte';
	import type { TvItem } from './items';

	let {
		items,
		onselect,
		columns = 4,
		onmore,
		onfocusitem
	}: {
		items: TvItem[];
		onselect: (item: TvItem) => void;
		columns?: number;
		onmore?: () => void;
		onfocusitem?: (item: TvItem) => void;
	} = $props();

	function focused(item: TvItem, index: number) {
		onfocusitem?.(item);
		if (onmore && index >= items.length - columns * 2) onmore();
	}
</script>

<div class="tv-vframe tv-grid-frame">
	<div class="tv-vbody tv-grid tv-grid-{columns}">
		{#each items as item, index (item.kind + item.id + index)}
			<Card {item} {onselect} onfocusitem={(entry) => focused(entry, index)} />
		{/each}
	</div>
</div>
