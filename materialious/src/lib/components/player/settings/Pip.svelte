<script lang="ts">
	import { _ } from '#lib/i18n/index';
	let { playerElement }: { playerElement: HTMLMediaElement } = $props();
</script>

{#if document.pictureInPictureEnabled}
	<button
		class="surface-container-highest"
		aria-label={$_('player.controls.pip')}
		title={$_('player.controls.pip')}
		onclick={() => {
			(playerElement as HTMLVideoElement).requestPictureInPicture();
		}}
	>
		<i>pip</i>
	</button>
{/if}
