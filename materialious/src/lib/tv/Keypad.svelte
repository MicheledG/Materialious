<script lang="ts">
	import { onMount } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import Icon from './Icon.svelte';

	// A numeric keypad for a PIN. It submits by itself on the last digit.
	let {
		length = 4,
		title,
		error = '',
		onsubmit,
		oncancel
	}: {
		length?: number;
		title: string;
		error?: string;
		onsubmit: (pin: string) => void | Promise<void>;
		oncancel: () => void;
	} = $props();

	let digits = $state('');
	let busy = false;
	let pad: HTMLElement | undefined = $state();

	onMount(() => pad?.querySelector<HTMLElement>('.tv-pad-key')?.focus({ preventScroll: true }));

	async function press(digit: string) {
		if (busy || digits.length >= length) return;
		digits += digit;
		if (digits.length < length) return;
		busy = true;
		const entered = digits;
		try {
			await onsubmit(entered);
		} finally {
			digits = '';
			busy = false;
		}
	}
</script>

<div class="tv-pin" data-tv-modal>
	<div class="tv-pin-title">{title}</div>
	<div class="tv-pin-dots" aria-live="polite">
		{#each Array.from({ length }, (_, position) => position) as index (index)}
			<span class="tv-pin-dot" class:filled={index < digits.length}></span>
		{/each}
	</div>
	<div class="tv-pin-error">{error}</div>
	<div class="tv-pad" bind:this={pad}>
		{#each ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as digit (digit)}
			<button class="tv-key tv-pad-key" onclick={() => press(digit)}>{digit}</button>
		{/each}
		<button
			class="tv-key tv-pad-key tv-key-fn"
			aria-label={$_('tv.delete')}
			onclick={() => (digits = digits.slice(0, -1))}
		>
			<Icon name="backspace" size={36} />
		</button>
		<button class="tv-key tv-pad-key" onclick={() => press('0')}>0</button>
		<button class="tv-key tv-pad-key tv-key-fn" aria-label={$_('cancel')} onclick={oncancel}>
			<Icon name="close" size={36} />
		</button>
	</div>
</div>
