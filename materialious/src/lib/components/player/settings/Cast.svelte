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
		castSource,
		onCastRequest
	}: {
		playerElement: HTMLMediaElement;
		castSource: CastableSource | null;
		/** Called before the picker, to fetch a source only the server can make. */
		onCastRequest?: () => unknown;
	} = $props();

	async function handleCastClick() {
		// A source may only be mintable on demand (a signed URL from the
		// server), and it has to be ready before the receiver is picked.
		if (!castSource && onCastRequest) {
			try {
				await onCastRequest();
			} catch {
				// Handled by the unavailable message below.
			}
		}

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
