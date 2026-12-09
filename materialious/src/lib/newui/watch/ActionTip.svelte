<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Tooltip from '#lib/newui/ui/tooltip/index.js';

	// A tooltip around any trigger: `trigger` renders the element with the merged props.
	let {
		label,
		trigger
	}: { label: string; trigger: Snippet<[{ props: Record<string, unknown> }]> } = $props();
</script>

<Tooltip.Root>
	<Tooltip.Trigger>
		{#snippet child({ props })}
			{@render trigger({ props })}
		{/snippet}
	</Tooltip.Trigger>
	<Tooltip.Content>{label}</Tooltip.Content>
</Tooltip.Root>
