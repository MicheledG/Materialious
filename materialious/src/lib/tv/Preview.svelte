<script lang="ts">
	import type { Preview } from './previewLookup';

	let { tile, label, left }: { tile: Preview; label: string; left: number } = $props();

	const WIDTH = 320;
	const scale = $derived(WIDTH / tile.width);
</script>

<span class="tv-preview" style="left:{left}px">
	<span class="tv-preview-clip" style="height:{Math.round(tile.height * scale)}px">
		<img
			alt=""
			src={tile.url}
			style="width:{Math.round(tile.sheet * scale)}px;left:{-Math.round(tile.x * scale)}px;top:{-Math.round(tile.y * scale)}px"
		/>
	</span>
	<span class="tv-preview-time">{label}</span>
</span>
