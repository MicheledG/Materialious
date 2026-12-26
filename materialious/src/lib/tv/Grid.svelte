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

	// A list read again keeps the cards it still has, and the focus on them; a video may be in it twice.
	const keys = $derived.by(() => {
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a local count, not state
		const seen = new Map<string, number>();
		return items.map((item) => {
			const key = item.kind + item.id;
			const times = seen.get(key) ?? 0;
			seen.set(key, times + 1);
			return `${key} ${times}`;
		});
	});

	function focused(item: TvItem, index: number) {
		onfocusitem?.(item);
		if (onmore && index >= items.length - columns * 2) onmore();
	}
</script>

<div class="tv-vframe tv-grid-frame">
	<div class="tv-vbody tv-grid tv-grid-{columns}">
		{#each items as item, index (keys[index])}
			<Card {item} {onselect} onfocusitem={(entry) => focused(entry, index)} />
		{/each}
	</div>
</div>
