<script lang="ts">
	import { onMount } from 'svelte';

	// Runs `run` once, when this is first drawn: for a page that has to act on what
	// a form component reports from inside its snippet.
	let { run }: { run: () => void } = $props();

	onMount(() => run());
</script>
