<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import { _ } from '#lib/i18n/index';
	import { formatCode, type LinkKind } from '#lib/qr/linkUrl';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as AlertDialog from '#lib/newui/ui/alert-dialog/index.js';
	import * as Card from '#lib/newui/ui/card/index.js';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';

	// What a scanned code asks of this device: a confirmation, then the result.
	let {
		stage,
		kind,
		code,
		message = '',
		onconfirm,
		ondecline,
		onhome
	}: {
		stage: 'checking' | 'confirm' | 'sending' | 'receiving' | 'done' | 'invalid' | 'already';
		kind: LinkKind;
		code: string;
		message?: string;
		onconfirm: () => void;
		ondecline: () => void;
		onhome: () => void;
	} = $props();

	const asking = $derived(stage === 'confirm' || stage === 'sending');
</script>

<div class="mx-auto flex w-full max-w-sm flex-col p-4 pt-12" class:invisible={asking}>
	<Card.Root>
		<Card.Content class="flex flex-col items-center gap-4 py-8 text-center">
			{#if stage === 'checking' || stage === 'receiving'}
				<Spinner class="size-6" />
				{#if stage === 'receiving' && message}<p class="text-sm">{message}</p>{/if}
			{:else if stage === 'done'}
				<Check class="size-6" />
				<p class="text-sm" role="status">{message}</p>
			{:else}
				<p class="text-sm" role="alert">{message}</p>
			{/if}
			{#if stage === 'done' || stage === 'invalid' || stage === 'already'}
				<Button onclick={onhome}>{$_('quickConnect.done')}</Button>
			{/if}
		</Card.Content>
	</Card.Root>
</div>

<AlertDialog.Root open={asking}>
	<AlertDialog.Content class="sm:max-w-sm">
		<AlertDialog.Header>
			<AlertDialog.Title>
				{$_(kind === 'q' ? 'link.signInTitle' : 'link.remoteTitle')}
			</AlertDialog.Title>
			<AlertDialog.Description>
				<span
					class="text-foreground block font-mono text-xl tracking-widest"
					data-testid="link-code"
				>
					{formatCode(code)}
				</span>
				{#if kind === 'q'}{$_('link.signInBody')}{/if}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel onclick={ondecline} disabled={stage === 'sending'}>
				{$_('cancel')}
			</AlertDialog.Cancel>
			<AlertDialog.Action
				onclick={(event: Event) => {
					event.preventDefault();
					onconfirm();
				}}
				disabled={stage === 'sending'}
				data-testid="link-confirm"
			>
				{#if stage === 'sending'}<Spinner />{/if}
				{$_(kind === 'q' ? 'link.confirmSignIn' : 'link.confirmLink')}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
