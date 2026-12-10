<script lang="ts">
	import { onDestroy } from 'svelte';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import MonitorSmartphone from '@lucide/svelte/icons/monitor-smartphone';
	import Send from '@lucide/svelte/icons/send';
	import Link from '@lucide/svelte/icons/link';
	import { _ } from '#lib/i18n/index';
	import {
		cancelQuickConnectSession,
		createQuickConnectSession,
		getQuickConnectStatus,
		normalizeQuickConnectCode,
		sendQuickConnectCredentials,
		sendToQuickConnectDevice
	} from '#lib/api/backend/quickconnect';
	import { addToast } from '#lib/components/Toast.svelte';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';

	// Same flow and handlers as the old QuickConnect.svelte.
	let phase = $state<'idle' | 'showing' | 'awaiting-send' | 'sent' | 'error'>('idle');
	let errorMessage = $state('');

	let code = $state('');
	let expiresAt = $state(0);
	let receiverPublicKey = $state<string | null>(null);
	let now = $state(Date.now());

	let tvCode = $state('');
	let tvStatus = $state<'idle' | 'sending' | 'sent' | 'unknown' | 'failed'>('idle');

	let pollTimer: ReturnType<typeof setInterval> | undefined;
	let clockTimer: ReturnType<typeof setInterval> | undefined;

	const remainingSeconds = $derived(Math.max(0, Math.ceil((expiresAt - now) / 1000)));

	async function generate() {
		const session = await createQuickConnectSession();
		if (!session) {
			errorMessage = $_('quickConnect.generateFailed');
			phase = 'error';
			return;
		}

		code = session.code;
		expiresAt = new Date(session.expires).getTime();
		receiverPublicKey = null;
		errorMessage = '';
		phase = 'showing';

		startClock();
		startPolling();
	}

	async function poll() {
		if (!code) return;

		if (Date.now() > expiresAt) {
			await cancel();
			errorMessage = $_('quickConnect.expired');
			phase = 'error';
			return;
		}

		const status = await getQuickConnectStatus(code);
		if (!status) {
			await cancel();
			errorMessage = $_('quickConnect.expired');
			phase = 'error';
			return;
		}

		if (status.status === 'completed') {
			stopPolling();
			phase = 'sent';
			return;
		}

		if (status.receiverPublicKey) {
			receiverPublicKey = status.receiverPublicKey;
			phase = 'awaiting-send';
		}
	}

	async function send() {
		if (!code || !receiverPublicKey) return;

		const success = await sendQuickConnectCredentials(code, receiverPublicKey);
		if (!success) {
			errorMessage = $_('quickConnect.sendFailed');
			phase = 'error';
			return;
		}

		await poll();
		if (phase === 'awaiting-send') phase = 'sent';

		addToast({ data: { text: $_('quickConnect.sent') } });
	}

	async function connectTv(event: Event) {
		event.preventDefault();
		const entered = normalizeQuickConnectCode(tvCode);
		if (entered.length !== 8 || tvStatus === 'sending') return;

		tvStatus = 'sending';
		try {
			tvStatus = await sendToQuickConnectDevice(entered);
		} catch {
			tvStatus = 'failed';
		}
		if (tvStatus === 'sent') {
			tvCode = '';
			addToast({ data: { text: $_('quickConnect.sent') } });
		}
	}

	async function cancel() {
		stopPolling();
		stopClock();
		if (code) await cancelQuickConnectSession(code);
		code = '';
		receiverPublicKey = null;
		phase = 'idle';
	}

	function startPolling() {
		stopPolling();
		void poll();
		pollTimer = setInterval(() => void poll(), 2500);
	}

	function stopPolling() {
		if (pollTimer) {
			clearInterval(pollTimer);
			pollTimer = undefined;
		}
	}

	function startClock() {
		stopClock();
		now = Date.now();
		clockTimer = setInterval(() => {
			now = Date.now();
		}, 1000);
	}

	function stopClock() {
		if (clockTimer) {
			clearInterval(clockTimer);
			clockTimer = undefined;
		}
	}

	onDestroy(() => {
		stopPolling();
		stopClock();
	});
</script>

<Field.Set>
	<Field.Legend>{$_('quickConnect.senderTitle')}</Field.Legend>
	<Field.Group>
		{#if phase === 'idle' || phase === 'error'}
			<div
				class="flex flex-wrap items-center gap-2 [&>button]:h-auto [&>button]:min-h-9 [&>button]:max-w-full [&>button]:py-1.5 [&>button]:whitespace-normal"
			>
				<Button variant="outline" onclick={generate}>
					<MonitorSmartphone />{$_('quickConnect.generate')}
				</Button>
			</div>
			{#if phase === 'error'}<Field.Error>{errorMessage}</Field.Error>{/if}
			<form class="flex flex-col gap-2" onsubmit={connectTv}>
				<Field.Field>
					<Field.Label for="quick-connect-tv-code"
						>{$_('quickConnect.deviceCodePlaceholder')}</Field.Label
					>
					<div
						class="flex flex-wrap gap-2 [&>button]:h-auto [&>button]:min-h-9 [&>button]:max-w-full [&>button]:py-1.5 [&>button]:whitespace-normal"
					>
						<Input
							id="quick-connect-tv-code"
							class="w-full min-w-0 flex-1 basis-40 font-mono uppercase"
							bind:value={tvCode}
							type="text"
							maxlength={9}
							autocomplete="off"
							autocapitalize="characters"
							spellcheck={false}
							oninput={() => (tvStatus = 'idle')}
						/>
						<Button type="submit" variant="outline" disabled={tvStatus === 'sending'}>
							{#if tvStatus === 'sending'}<Spinner />{:else}<Link />{/if}
							{$_('quickConnect.tvConnect')}
						</Button>
					</div>
				</Field.Field>
				{#if tvStatus === 'unknown'}
					<Field.Error>{$_('quickConnect.deviceUnknownCode')}</Field.Error>
				{:else if tvStatus === 'failed'}
					<Field.Error>{$_('quickConnect.sendFailed')}</Field.Error>
				{/if}
			</form>
		{:else if phase === 'showing' || phase === 'awaiting-send'}
			<p class="font-mono text-3xl font-semibold tracking-[0.25em] break-all" data-testid="qc-code">
				{code}
			</p>
			<p class="text-sm">
				{$_(
					phase === 'awaiting-send'
						? 'quickConnect.deviceConnected'
						: 'quickConnect.waitingForDevice'
				)}
			</p>
			<p class="text-muted-foreground text-sm">
				{$_('quickConnect.expiresIn', { seconds: remainingSeconds })}
			</p>
			<div
				class="flex flex-wrap gap-2 [&>button]:h-auto [&>button]:min-h-9 [&>button]:max-w-full [&>button]:py-1.5 [&>button]:whitespace-normal"
			>
				{#if phase === 'awaiting-send'}
					<Button onclick={send}><Send />{$_('quickConnect.send')}</Button>
				{/if}
				<Button variant="outline" onclick={cancel}>{$_('cancel')}</Button>
			</div>
		{:else if phase === 'sent'}
			<p class="flex items-center gap-2 text-sm">
				<CircleCheck class="size-4 shrink-0" />{$_('quickConnect.sent')}
			</p>
			<div>
				<Button variant="outline" onclick={() => void cancel()}>{$_('quickConnect.done')}</Button>
			</div>
		{/if}
	</Field.Group>
</Field.Set>
