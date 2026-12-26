<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import Icon from './Icon.svelte';

	// The on-screen QWERTY keyboard. The digits sit on top, as in the approved
	// design; a keyboard for a sign-in form (`full`) adds shift, symbols and the
	// characters an address or a password needs.
	let {
		value = $bindable(''),
		full = false,
		submitLabel,
		onsubmit
	}: {
		value: string;
		full?: boolean;
		submitLabel: string;
		onsubmit: () => void;
	} = $props();

	let layer = $state<'lower' | 'upper' | 'sym'>('lower');

	const LAYERS: Record<'lower' | 'upper' | 'sym', string[]> = {
		lower: ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
		upper: ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'],
		sym: ['1234567890', '!@#$%^&*()', '-_=+[]{};', ':\'"<>?/\\|']
	};

	const rows = $derived(LAYERS[layer].map((row) => row.split('')));

	function press(character: string) {
		value += character;
		// A capital for one letter, as a phone does.
		if (layer === 'upper') layer = 'lower';
	}

	function backspace() {
		value = value.slice(0, -1);
	}

	// A keyboard plugged into the TV (or a phone typing through the remote app) types
	// straight into the field, so the grid is only for the remote's arrows. Taken in the
	// capture phase so a Backspace deletes a letter instead of acting as Back.
	$effect(() => {
		function typed(event: KeyboardEvent) {
			if (event.ctrlKey || event.altKey || event.metaKey) return;
			if (event.key === 'Backspace' && event.keyCode === 8 && value !== '') {
				event.preventDefault();
				event.stopImmediatePropagation();
				backspace();
				return;
			}
			if (event.key.length !== 1) return;
			if (!full && !/^[\p{L}\p{N} '\-.]$/u.test(event.key)) return;
			event.preventDefault();
			event.stopImmediatePropagation();
			press(event.key);
		}
		window.addEventListener('keydown', typed, true);
		return () => window.removeEventListener('keydown', typed, true);
	});
</script>

<div class="tv-kbd" data-tv-keyboard>
	{#each rows as row, index (index)}
		<div class="tv-kbd-row" class:tv-kbd-row-in={index >= 2}>
			{#each row as character (character)}
				<button class="tv-key" aria-label={character} onclick={() => press(character)}
					>{character}</button
				>
			{/each}
		</div>
	{/each}
	<div class="tv-kbd-row">
		{#if full}
			<button
				class="tv-key tv-key-fn"
				aria-label={$_('tv.shift')}
				onclick={() => (layer = layer === 'upper' ? 'lower' : 'upper')}>Aa</button
			>
			<button
				class="tv-key tv-key-fn"
				aria-label={$_('tv.symbols')}
				onclick={() => (layer = layer === 'sym' ? 'lower' : 'sym')}>#+=</button
			>
			<button class="tv-key" aria-label="." onclick={() => press('.')}>.</button>
			<button class="tv-key" aria-label="@" onclick={() => press('@')}>@</button>
		{/if}
		<button class="tv-key tv-key-space" onclick={() => press(' ')}>{$_('tv.space')}</button>
		<button class="tv-key tv-key-fn tv-key-back" aria-label={$_('tv.delete')} onclick={backspace}>
			<Icon name="backspace" size={36} />
		</button>
		<button class="tv-key tv-key-go" onclick={onsubmit}>{submitLabel}</button>
	</div>
</div>
