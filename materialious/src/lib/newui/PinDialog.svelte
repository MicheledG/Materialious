<script lang="ts">
	import * as Dialog from '#lib/newui/ui/dialog/index.js';
	import * as InputOTP from '#lib/newui/ui/input-otp/index.js';
	import { PIN_LENGTH } from './pin';

	interface Props {
		title: string;
		/** Shown when the PIN is being set: it locks this device only. */
		note?: string;
		/** Resolves to an error message, or null when the PIN was accepted. */
		onsubmit: (pin: string) => Promise<string | null>;
		oncancel: () => void;
	}

	let { title, note, onsubmit, oncancel }: Props = $props();

	let pin = $state('');
	let error = $state('');
	let busy = $state(false);

	async function complete(value: string) {
		if (busy) return;
		busy = true;
		const result = await onsubmit(value);
		busy = false;
		if (result) {
			error = result;
			pin = '';
		}
	}
</script>

<Dialog.Root open onOpenChange={(open) => !open && oncancel()}>
	<Dialog.Content class="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xs">
		<Dialog.Header>
			<Dialog.Title>{title}</Dialog.Title>
			{#if note}<Dialog.Description>{note}</Dialog.Description>{/if}
		</Dialog.Header>
		<div class="flex flex-col items-center gap-3">
			<InputOTP.Root
				maxlength={PIN_LENGTH}
				bind:value={pin}
				inputmode="numeric"
				onComplete={complete}
				oninput={() => (error = '')}
			>
				{#snippet children({ cells })}
					<InputOTP.Group>
						{#each cells as cell, index (index)}
							<InputOTP.Slot {cell} />
						{/each}
					</InputOTP.Group>
				{/snippet}
			</InputOTP.Root>
			<p class="text-destructive min-h-5 text-sm" role="alert">{error}</p>
		</div>
	</Dialog.Content>
</Dialog.Root>
