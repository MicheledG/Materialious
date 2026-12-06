<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { addToast } from '#lib/components/Toast.svelte';
	import {
		prepareRemotePlayback,
		supportsRemotePlayback,
		type CastableSource
	} from '#lib/player/cast';

	let {
		playerElement,
		castSource
	}: {
		playerElement: HTMLMediaElement;
		castSource: CastableSource | null;
	} = $props();

	async function handleCastClick() {
		if (!castSource) {
			addToast({ data: { text: $_('player.castUnavailable'), icon: 'cast' } });
			return;
		}

		if (!prepareRemotePlayback(playerElement, castSource) || !playerElement.remote) return;

		try {
			await playerElement.remote.prompt();
		} catch {
			// The user dismissed the target picker, or no device was available.
		}
	}
</script>

{#if supportsRemotePlayback(playerElement)}
	<button
		class="surface-container-highest"
		onclick={handleCastClick}
		title={$_('player.controls.cast')}
	>
		<i>cast</i>
	</button>
{/if}
