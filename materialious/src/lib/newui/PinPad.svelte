<script lang="ts">
	import { onMount } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { PIN_LENGTH } from './pin';

	interface Props {
		title: string;
		note?: string;
		/** Resolves to an error message, or null when the PIN was accepted. */
		onsubmit: (pin: string) => Promise<string | null>;
		oncancel: () => void;
	}

	let { title, note, onsubmit, oncancel }: Props = $props();

	let pin = $state('');
	let error = $state('');
	let busy = $state(false);

	async function press(digit: string) {
		if (busy || pin.length >= PIN_LENGTH) return;
		pin += digit;
		error = '';
		if (pin.length === PIN_LENGTH) {
			busy = true;
			const result = await onsubmit(pin);
			busy = false;
			if (result) {
				error = result;
				pin = '';
			}
		}
	}

	function erase() {
		if (!busy) pin = pin.slice(0, -1);
	}

	function onKey(event: KeyboardEvent) {
		if (/^[0-9]$/.test(event.key)) void press(event.key);
		else if (event.key === 'Backspace') erase();
		else if (event.key === 'Escape') oncancel();
		else return;
		event.preventDefault();
	}

	onMount(() => {
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	});
</script>

<div class="nu-pin" role="dialog" aria-label={title}>
	<h2>{title}</h2>
	<div class="nu-dots" aria-live="polite">
		{#each Array.from({ length: PIN_LENGTH }, (_, i) => i) as i (i)}
			<i class:on={i < pin.length}></i>
		{/each}
	</div>
	<p class="nu-err" role="alert">{error}</p>
	<div class="nu-keys">
		{#each ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as digit (digit)}
			<button type="button" class="nu-key" onclick={() => press(digit)}>{digit}</button>
		{/each}
		<button type="button" class="nu-key" onclick={oncancel} aria-label={$_('cancel')}>
			<i>close</i>
		</button>
		<button type="button" class="nu-key" onclick={() => press('0')}>0</button>
		<button type="button" class="nu-key" onclick={erase} aria-label={$_('newUi.delete')}>
			<i>backspace</i>
		</button>
	</div>
	{#if note}<p class="nu-note">{note}</p>{/if}
</div>
