<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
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
	import CodeWithQr from '#lib/components/CodeWithQr.svelte';
	import { pageHidden, whenVisible } from '#lib/qr/linkOrigin';
	import { startRenewal, type Renewal } from '#lib/qr/renewal';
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

	let tvCode = $state('');
	let tvStatus = $state<'idle' | 'sending' | 'sent' | 'unknown' | 'failed'>('idle');

	let pollTimer: ReturnType<typeof setInterval> | undefined;
	let renewal: Renewal | undefined;

	// A code for another device to enter or scan. While nobody has joined it, a
	// new one replaces it as it runs out.
	function generate() {
		renewal?.stop();
		renewal = startRenewal({
			mint: async () => {
				const session = await createQuickConnectSession();
				if (!session) return null;
				return { code: session.code, expires: new Date(session.expires).getTime() };
			},
			onCode: (minted) => {
				if (code) void cancelQuickConnectSession(code);
				code = minted.code;
				expiresAt = minted.expires;
				receiverPublicKey = null;
				errorMessage = '';
				phase = 'showing';
				startPolling();
			},
			onDiscard: (late) => void cancelQuickConnectSession(late.code),
			onFail: () => {
				if (!code) {
					errorMessage = $_('quickConnect.generateFailed');
					phase = 'error';
				}
			},
			hidden: pageHidden,
			leadMs: 1500
		});
	}

	onMount(() => whenVisible(() => renewal?.wake()));

	async function poll() {
		if (!code) return;

		if (pageHidden()) return;

		// A device has joined: this code is the one to finish, so it is not replaced.
		if (phase === 'awaiting-send' && Date.now() > expiresAt) {
			await cancel();
			errorMessage = $_('quickConnect.expired');
			phase = 'error';
			return;
		}

		const status = await getQuickConnectStatus(code);
		if (!status) {
			if (phase === 'showing') {
				renewal?.renewNow();
				return;
			}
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
			renewal?.stop();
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
		renewal?.stop();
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

	onDestroy(() => {
		stopPolling();
		renewal?.stop();
		if (code && (phase === 'showing' || phase === 'awaiting-send'))
			void cancelQuickConnectSession(code);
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
			<div class="flex justify-start">
				<CodeWithQr
					{code}
					expires={expiresAt}
					kind="q"
					qrSize={208}
					codeSize={32}
					testid="qc-code"
				/>
			</div>
			<p class="text-sm">
				{$_(
					phase === 'awaiting-send'
						? 'quickConnect.deviceConnected'
						: 'quickConnect.waitingForDevice'
				)}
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
