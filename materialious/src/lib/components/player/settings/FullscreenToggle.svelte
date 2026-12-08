<script lang="ts">
	import { _ } from '#lib/i18n/index';
	let {
		playerIsFullscreen,
		toggleFullscreen
	}: { playerIsFullscreen: boolean; toggleFullscreen: () => void } = $props();
</script>

<button
	class="surface-container-highest"
	aria-label={$_('layout.binds.toggleFullscreen')}
	title={$_('layout.binds.toggleFullscreen')}
	onclick={toggleFullscreen}
>
	<i>
		{#if playerIsFullscreen}
			fullscreen_exit
		{:else}
			fullscreen
		{/if}
	</i>
</button>
