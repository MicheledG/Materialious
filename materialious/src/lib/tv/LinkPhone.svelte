<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import CodeWithQr from '#lib/components/CodeWithQr.svelte';
	import { pageHidden, whenVisible } from '#lib/qr/linkOrigin';
	import { startRenewal, type Renewal } from '#lib/qr/renewal';
	import { registerBack } from './nav';
	import MarkLogo from './MarkLogo.svelte';
	import { tvReceiver } from './remote';

	// A code another account types into the phone's remote to control this TV, or
	// scans: the QR code opens the same link on the phone. The phones of this TV's
	// own account need none. A new code replaces the old one when it runs out.
	let { onclose }: { onclose: () => void } = $props();

	const receiver = tvReceiver();
	const status = receiver.status;

	let code = $state('');
	let expires = $state(0);
	let failed = $state(false);
	let panel: HTMLElement | undefined = $state();
	let renewal: Renewal | undefined;

	onMount(() => {
		renewal = startRenewal({
			mint: () => receiver.pairingCode(),
			onCode: (minted) => {
				failed = false;
				code = minted.code;
				expires = minted.expires;
			},
			onFail: () => {
				failed = true;
				code = '';
			},
			hidden: pageHidden,
			leadMs: 1000
		});
		const stopWatching = whenVisible(() => renewal?.wake());
		// The row that opened this is gone: focus has to land on the panel.
		void tick().then(() =>
			panel?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
		);
		const release = registerBack(() => {
			onclose();
			return true;
		});
		return () => {
			renewal?.stop();
			stopWatching();
			release();
		};
	});
</script>

<div class="tv-signin" data-tv-modal bind:this={panel}>
	<div class="tv-picker-logo"><MarkLogo size={72} /></div>
	<div class="tv-signin-body">
		<div class="tv-signin-title">{$_('remote.linkPhone')}</div>
		{#if failed}
			<div class="tv-signin-line tv-error">{$_('remote.codeFailed')}</div>
		{:else if code}
			<CodeWithQr
				tv
				dashed
				{code}
				{expires}
				kind="p"
				qrSize={440}
				codeSize={120}
				ringSize={56}
				testid="tv-link-code"
			/>
		{/if}
		<div class="tv-signin-line">{$_('remote.linked', { count: $status.links })}</div>
		<div class="tv-actions">
			<button class="tv-button" onclick={() => renewal?.renewNow()}>{$_('remote.newCode')}</button>
			{#if $status.links > 0}
				<button
					class="tv-button tv-button-quiet"
					onclick={() => {
						// This button leaves with the last link: focus moves to New code first.
						panel?.querySelector<HTMLElement>('.tv-actions button')?.focus({ preventScroll: true });
						void receiver.unlinkAll();
					}}
				>
					{$_('remote.unlink')}
				</button>
			{/if}
			<button class="tv-button tv-button-quiet" onclick={onclose}>{$_('cancel')}</button>
		</div>
	</div>
</div>
