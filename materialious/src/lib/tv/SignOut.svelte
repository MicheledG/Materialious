<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { signOut } from '#lib/auth';
	import { flushGone, registerBack } from './nav';
	import MarkLogo from './MarkLogo.svelte';

	// Signing back in on a TV is slow, so it is asked first.
	let { name, onclose }: { name: string; onclose: () => void } = $props();

	let panel: HTMLElement | undefined = $state();

	function confirm() {
		flushGone();
		void signOut();
	}

	onMount(() => {
		void tick().then(() =>
			panel?.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true })
		);
		return registerBack(() => {
			onclose();
			return true;
		});
	});
</script>

<div class="tv-signin" data-tv-modal bind:this={panel}>
	<div class="tv-picker-logo"><MarkLogo size={72} /></div>
	<div class="tv-signin-body">
		<div class="tv-signin-title">{$_('newUi.signOutName', { name })}</div>
		<div class="tv-actions">
			<button class="tv-button" data-testid="tv-sign-out-confirm" onclick={confirm}>
				{$_('layout.profiles.signOut')}
			</button>
			<button class="tv-button tv-button-quiet" data-first onclick={onclose}>{$_('cancel')}</button>
		</div>
	</div>
</div>
