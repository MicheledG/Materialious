<script lang="ts">
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import { playerIsInWindowFullscreen, playerTheatreModeIsActive } from '#lib/store';

	let { children }: { children: Snippet } = $props();

	const onWatch = $derived(page.route.id === '/(app)/watch/[slug]');
	// `!` on the padding: BeerCSS's unlayered `* { padding: 0 }` beats a layered utility, and this wrapper cannot take data-slot (the revert would reach the legacy player inside).
	// Player left, Up next right; theatre and fullscreen give the player the full width.
	const split = $derived(onWatch && !$playerTheatreModeIsActive && !$playerIsInWindowFullscreen);
</script>

<div class="@container">
	<div
		class={[
			onWatch &&
				'flex flex-col gap-4 @4xl:gap-x-4 @4xl:p-4! [&>[data-newui-player]]:bg-background [&>[data-newui-player]]:sticky [&>[data-newui-player]]:top-0 [&>[data-newui-player]]:z-20 @4xl:[&>[data-newui-player]]:static',
			split &&
				'@4xl:grid @4xl:grid-cols-[minmax(0,3fr)_minmax(0,1fr)] @4xl:grid-rows-[auto_1fr] @4xl:[&>[data-newui-player]]:col-start-1 @4xl:[&>[data-newui-player]]:row-start-1'
		]}
	>
		{@render children()}
	</div>
</div>
