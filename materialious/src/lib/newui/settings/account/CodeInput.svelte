<script lang="ts">
	import * as InputOTP from '#lib/newui/ui/input-otp/index.js';

	// A six digit authentication code. Stock InputOTP, bound to a string.
	let {
		value = $bindable(''),
		id,
		disabled = false,
		onComplete
	}: {
		value?: string;
		id?: string;
		disabled?: boolean;
		onComplete?: (value: string) => void;
	} = $props();
</script>

<InputOTP.Root maxlength={6} bind:value inputmode="numeric" {disabled} {onComplete} {id}>
	{#snippet children({ cells })}
		<InputOTP.Group>
			{#each cells as cell, index (index)}
				<InputOTP.Slot {cell} />
			{/each}
		</InputOTP.Group>
	{/snippet}
</InputOTP.Root>
