<script lang="ts">
	import { Skeleton } from '#lib/newui/ui/skeleton/index.js';

	let { count = 8 }: { count?: number } = $props();
	const cards = $derived(Array.from({ length: count }, (_, index) => index));
</script>

<!-- The same grid as ItemGrid, so the cards land where the placeholders were. -->
<div
	class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6"
	aria-busy="true"
>
	{#each cards as card (card)}
		<div class="flex flex-col gap-3">
			<Skeleton class="aspect-video w-full" />
			<div class="flex gap-3">
				<Skeleton class="size-9 shrink-0 rounded-full" />
				<div class="flex flex-1 flex-col gap-2">
					<Skeleton class="h-4 w-full" />
					<Skeleton class="h-4 w-2/3" />
				</div>
			</div>
		</div>
	{/each}
</div>
