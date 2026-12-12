<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { _ } from '#lib/i18n/index';
	import { registerBack } from './nav';
	import MarkLogo from './MarkLogo.svelte';
	import { tvReceiver } from './remote';

	// A code another account types into the phone's remote to control this TV. The
	// phones of this TV's own account need none.
	let { onclose }: { onclose: () => void } = $props();

	const receiver = tvReceiver();
	const status = receiver.status;

	let code = $state('');
	let left = $state(0);
	let failed = $state(false);
	let timer: ReturnType<typeof setInterval> | undefined;
	let panel: HTMLElement | undefined = $state();

	async function mint() {
		failed = false;
		const minted = await receiver.pairingCode();
		if (!minted) {
			failed = true;
			code = '';
			return;
		}
		code = minted.code.slice(0, 4) + '-' + minted.code.slice(4);
		left = Math.max(0, Math.round((minted.expires - Date.now()) / 1000));
	}

	onMount(() => {
		void mint();
		// The row that opened this is gone: focus has to land on the panel.
		void tick().then(() => panel?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true }));
		timer = setInterval(() => {
			left = Math.max(0, left - 1);
			if (code && left === 0) void mint();
		}, 1000);
		const release = registerBack(() => {
			onclose();
			return true;
		});
		return () => {
			if (timer) clearInterval(timer);
			release();
		};
	});

	const clock = $derived(`${Math.floor(left / 60)}:${left % 60 < 10 ? '0' : ''}${left % 60}`);
</script>

<div class="tv-signin" data-tv-modal bind:this={panel}>
	<div class="tv-picker-logo"><MarkLogo size={72} /></div>
	<div class="tv-signin-body">
		<div class="tv-signin-title">{$_('remote.linkPhone')}</div>
		{#if failed}
			<div class="tv-signin-line tv-error">{$_('remote.codeFailed')}</div>
		{:else}
			<div class="tv-code" aria-live="polite" data-testid="tv-link-code">{code}</div>
			<div class="tv-signin-line">{code ? clock : ''}</div>
			<div class="tv-signin-line tv-muted">{$_('remote.linkHint')}</div>
		{/if}
		<div class="tv-signin-line">{$_('remote.linked', { count: $status.links })}</div>
		<div class="tv-actions">
			<button class="tv-button" onclick={() => void mint()}>{$_('remote.newCode')}</button>
			{#if $status.links > 0}
				<button class="tv-button tv-button-quiet" onclick={() => void receiver.unlinkAll()}>
					{$_('remote.unlink')}
				</button>
			{/if}
			<button class="tv-button tv-button-quiet" onclick={onclose}>{$_('cancel')}</button>
		</div>
	</div>
</div>
