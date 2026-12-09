<script lang="ts">
	import type { Component } from 'svelte';

	// Loads a new-interface page on demand, so the old interface never downloads
	// it or the Tailwind CSS it brings (docs/NEW-UI.md, "Isolation"). `load` is
	// undefined in the Tizen build, which has no new interface.
	interface Props {
		load?: () => Promise<{ default: Component<any> }>;
		[key: string]: unknown;
	}

	let { load, ...rest }: Props = $props();
	let View = $state<Component<any> | null>(null);

	$effect(() => {
		if (!View && load) void load().then((module) => (View = module.default));
	});
</script>

{#if View}<View {...rest} />{/if}
