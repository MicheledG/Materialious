<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { logoutOtherDevices, logoutOthersMessage } from '#lib/api/backend/devices';
	import { registerBack } from './nav';
	import MarkLogo from './MarkLogo.svelte';

	// Asks once, in the one sentence that matters, then does it.
	let { onclose }: { onclose: () => void } = $props();

	let panel: HTMLElement | undefined = $state();
	let stage = $state<'ask' | 'busy' | 'done' | 'failed'>('ask');
	let ended = $state<number | null>(null);

	onMount(() => {
		void tick().then(() =>
			panel?.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true })
		);
		return registerBack(() => {
			onclose();
			return true;
		});
	});

	async function confirm() {
		stage = 'busy';
		ended = await logoutOtherDevices();
		stage = ended === null ? 'failed' : 'done';
		await tick();
		panel?.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true });
	}
</script>

<div class="tv-signin" data-tv-modal bind:this={panel}>
	<div class="tv-picker-logo"><MarkLogo size={72} /></div>
	<div class="tv-signin-body">
		<div class="tv-signin-title">{$_('layout.logoutOthersTitle')}</div>
		<div class="tv-signin-line" data-testid="tv-logout-others-line">
			{#if stage === 'done'}{$_(...logoutOthersMessage(ended))}
			{:else if stage === 'failed'}{$_('layout.logoutOthersFailed')}
			{:else}{$_('layout.logoutOthersBody')}{/if}
		</div>
		<div class="tv-actions">
			{#if stage === 'ask' || stage === 'busy'}
				<button
					class="tv-button"
					data-first
					data-testid="tv-logout-others-confirm"
					disabled={stage === 'busy'}
					onclick={() => void confirm()}
				>
					{$_('layout.logoutOthers')}
				</button>
				<button class="tv-button tv-button-quiet" onclick={onclose}>{$_('cancel')}</button>
			{:else}
				<button class="tv-button" data-first onclick={onclose}>{$_('quickConnect.done')}</button>
			{/if}
		</div>
	</div>
</div>
