<script lang="ts">
	import InfiniteLoadingBase, { type InfiniteEvent } from 'svelte-infinite-loading';
	import LoadError from '#lib/newui/LoadError.svelte';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';

	let { onload }: { onload: (event: InfiniteEvent) => void | Promise<void> } = $props();

	/** A page that did not arrive is not the end of the list: it can be asked for again. */
	async function load(event: InfiniteEvent) {
		try {
			await onload(event);
		} catch {
			event.detail.error();
		}
	}
</script>

<InfiniteLoadingBase distance={100} on:infinite={load}>
	<span slot="noResults"></span>
	<div slot="spinner" class="flex justify-center py-6"><Spinner /></div>
	<div slot="error" let:attemptLoad><LoadError onretry={() => attemptLoad()} /></div>
</InfiniteLoadingBase>
