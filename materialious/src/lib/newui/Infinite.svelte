<script lang="ts">
	import InfiniteLoadingBase, { type InfiniteEvent } from 'svelte-infinite-loading';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';

	let { onload }: { onload: (event: InfiniteEvent) => void | Promise<void> } = $props();
</script>

<InfiniteLoadingBase distance={100} on:infinite={(event) => onload(event)}>
	<span slot="noResults"></span>
	<div slot="spinner" class="flex justify-center py-6"><Spinner /></div>
</InfiniteLoadingBase>
