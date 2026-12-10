<script lang="ts">
	import { onMount } from 'svelte';
	import { fromAction } from 'svelte/attachments';
	import { qr } from '@svelte-put/qr/svg';
	import { Clipboard } from '@capacitor/clipboard';
	import Copy from '@lucide/svelte/icons/copy';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import { addToast } from '#lib/components/Toast.svelte';
	import { _ } from '#lib/i18n/index';
	import type { DerivePassword } from '#lib/api/backend/index';
	import {
		getTwoFactorStatus,
		cancelTwoFactorSetup,
		changeTwoFactor,
		confirmTwoFactor,
		type TwoFactorStatus
	} from '#lib/api/backend/twoFactor';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';
	import CodeInput from './CodeInput.svelte';

	// Same flow and handlers as the old TwoFactor.svelte.
	let { derivePassword }: { derivePassword: DerivePassword } = $props();
	let status = $state<TwoFactorStatus>();
	let password = $state('');
	let token = $state('');
	let busy = $state(false);
	let message = $state('');
	let action = $state<'POST' | 'DELETE' | null>(null);

	async function load() {
		busy = true;
		message = '';
		try {
			status = await getTwoFactorStatus();
		} catch {
			message = $_('twoFactor.failed');
		} finally {
			busy = false;
		}
	}
	onMount(() => {
		void load();
	});

	async function change(event: SubmitEvent) {
		event.preventDefault();
		if (busy || !action) return;
		busy = true;
		message = '';
		try {
			status = await changeTwoFactor(
				action,
				password,
				derivePassword,
				action === 'DELETE' ? token : undefined
			);
			action = null;
			token = '';
		} catch {
			message = $_('twoFactor.changeFailed');
		} finally {
			password = '';
			token = '';
			busy = false;
		}
	}

	async function cancelSetup() {
		if (busy) return;
		busy = true;
		message = '';
		try {
			status = await cancelTwoFactorSetup();
			token = '';
			password = '';
			action = null;
		} catch {
			message = $_('twoFactor.cancelFailed');
		} finally {
			busy = false;
		}
	}

	async function confirm(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		message = '';
		try {
			await confirmTwoFactor(token);
			status = { configured: true, verified: true };
		} catch {
			message = $_('twoFactor.invalidCode');
		} finally {
			token = '';
			busy = false;
		}
	}

	async function copySecret() {
		if (!status?.secret) return;
		try {
			await Clipboard.write({ string: status.secret });
			message = '';
			addToast({ data: { text: $_('player.share.copiedSuccess') } });
		} catch {
			message = $_('twoFactor.copyFailed');
		}
	}
</script>

<Field.Set>
	<Field.Legend>{$_('twoFactor.title')}</Field.Legend>
	<Field.Group>
		{#if message}<Field.Error>{message}</Field.Error>{/if}
		{#if !status}
			<div>
				<Button variant="outline" disabled={busy} onclick={load}>{$_('twoFactor.retry')}</Button>
			</div>
		{:else if action}
			<form class="flex flex-col gap-4" onsubmit={change}>
				<Field.Field>
					<Field.Label for="two-factor-password">{$_('layout.currentPassword')}</Field.Label>
					<Input
						id="two-factor-password"
						type="password"
						autocomplete="current-password"
						bind:value={password}
						required
						disabled={busy}
					/>
				</Field.Field>
				{#if action === 'DELETE' && status.verified}
					<Field.Field>
						<Field.Label for="disable-two-factor-code">{$_('twoFactor.code')}</Field.Label>
						<CodeInput id="disable-two-factor-code" bind:value={token} disabled={busy} />
					</Field.Field>
				{/if}
				<div
					class="flex flex-wrap gap-2 [&>button]:h-auto [&>button]:min-h-9 [&>button]:max-w-full [&>button]:py-1.5 [&>button]:whitespace-normal"
				>
					<Button
						type="submit"
						disabled={busy ||
							!password ||
							(action === 'DELETE' && status.verified && !/^[0-9]{6}$/.test(token))}
					>
						{#if busy}<Spinner />{/if}
						{$_(action === 'POST' ? 'twoFactor.enable' : 'twoFactor.remove')}
					</Button>
					<Button
						type="button"
						variant="outline"
						disabled={busy}
						onclick={() => {
							action = null;
							password = '';
							token = '';
							message = '';
						}}>{$_('cancel')}</Button
					>
				</div>
			</form>
		{:else if status.verified}
			<p class="flex items-center gap-2 text-sm">
				<ShieldCheck class="size-4 shrink-0" />{$_('twoFactor.enabled')}
			</p>
			<div>
				<Button
					variant="outline"
					disabled={busy}
					onclick={() => {
						action = 'DELETE';
					}}>{$_('twoFactor.disable')}</Button
				>
			</div>
		{:else if status.secret && status.uri}
			<div class="w-fit max-w-full rounded-md bg-white p-1">
				<svg
					{@attach fromAction(qr, () => ({
						data: status?.uri ?? '',
						margin: 4,
						moduleFill: '#000',
						anchorOuterFill: '#000',
						anchorInnerFill: '#000'
					}))}
					width="208"
					height="208"
					role="img"
					aria-label={$_('twoFactor.qrLabel')}
					class="h-auto max-w-full"
				/>
			</div>
			<div class="flex flex-col gap-2">
				<span class="text-sm font-medium">{$_('twoFactor.secret')}</span>
				<div
					class="flex flex-wrap items-center gap-2 [&>button]:h-auto [&>button]:min-h-9 [&>button]:max-w-full [&>button]:py-1.5 [&>button]:whitespace-normal"
				>
					<code class="bg-muted rounded-md px-2 py-1 text-sm break-all">{status.secret}</code>
					<Button type="button" variant="outline" size="sm" onclick={copySecret}>
						<Copy />{$_('twoFactor.copy')}
					</Button>
				</div>
			</div>
			<Field.Description>{$_('twoFactor.recoveryNotice')}</Field.Description>
			<form class="flex flex-col gap-4" onsubmit={confirm}>
				<Field.Field>
					<Field.Label for="setup-two-factor-code">{$_('twoFactor.code')}</Field.Label>
					<CodeInput id="setup-two-factor-code" bind:value={token} disabled={busy} />
				</Field.Field>
				<div
					class="flex flex-wrap gap-2 [&>button]:h-auto [&>button]:min-h-9 [&>button]:max-w-full [&>button]:py-1.5 [&>button]:whitespace-normal"
				>
					<Button type="submit" disabled={busy || !/^[0-9]{6}$/.test(token)}>
						{#if busy}<Spinner />{/if}
						{$_('twoFactor.verify')}
					</Button>
					<Button type="button" variant="outline" disabled={busy} onclick={cancelSetup}>
						{$_('twoFactor.cancelSetup')}
					</Button>
				</div>
			</form>
		{:else}
			<Field.Description>{$_('twoFactor.recoveryNotice')}</Field.Description>
			<div>
				<Button
					variant="outline"
					disabled={busy}
					onclick={() => {
						action = 'POST';
					}}>{$_('twoFactor.enable')}</Button
				>
			</div>
		{/if}
	</Field.Group>
</Field.Set>
