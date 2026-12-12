<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { addToast } from '#lib/components/Toast.svelte';
	import { Capacitor } from '@capacitor/core';
	import { castTo, loadSdk, senderSupported, type CastMeta } from '#lib/player/castSender';
	import {
		prepareRemotePlayback,
		supportsRemotePlayback,
		type CastableSource
	} from '#lib/player/cast';

	let {
		playerElement,
		castSource,
		onCastRequest,
		castMeta
	}: {
		playerElement: HTMLMediaElement;
		castSource: CastableSource | null;
		/** Called before the picker, to fetch a source only the server can make. */
		onCastRequest?: () => unknown;
		/** What the receiver shows and where it starts; with it, Chrome casts through the Cast SDK. */
		castMeta?: () => CastMeta;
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

		// Chrome: the Cast SDK, whose session outlives the page's own player.
		if (castMeta && senderSupported(navigator.userAgent, Capacitor.isNativePlatform())) {
			if (await loadSdk()) {
				const outcome = await castTo(castSource, castMeta());
				if (outcome === 'started') {
					playerElement.pause();
					return;
				}
				if (outcome === 'cancelled') return;
			}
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
