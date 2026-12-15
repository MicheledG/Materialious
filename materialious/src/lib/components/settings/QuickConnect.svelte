<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { onDestroy, onMount } from 'svelte';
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

		addToast({
			data: {
				text: $_('quickConnect.sent')
			}
		});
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

{#if phase === 'idle' || phase === 'error'}
	<nav class="no-space">
		<button class="secondary" onclick={generate}>
			<i>devices</i>
			<span>{$_('quickConnect.generate')}</span>
		</button>
		{#if phase === 'error'}
			<p class="error-text small-text">{errorMessage}</p>
		{/if}
	</nav>
	<div class="small-space"></div>
	<form class="row no-margin no-padding quick-connect-tv" onsubmit={connectTv}>
		<div class="field label border max no-margin">
			<input
				id="quick-connect-tv-code"
				bind:value={tvCode}
				type="text"
				maxlength="9"
				autocomplete="off"
				autocapitalize="characters"
				spellcheck="false"
				oninput={() => (tvStatus = 'idle')}
			/>
			<label for="quick-connect-tv-code">{$_('quickConnect.deviceCodePlaceholder')}</label>
		</div>
		<button type="submit" class="secondary" disabled={tvStatus === 'sending'}>
			<i>link</i>
			<span>{$_('quickConnect.tvConnect')}</span>
		</button>
	</form>
	{#if tvStatus === 'unknown'}
		<p class="error-text small-text">{$_('quickConnect.deviceUnknownCode')}</p>
	{:else if tvStatus === 'failed'}
		<p class="error-text small-text">{$_('quickConnect.sendFailed')}</p>
	{/if}
{:else}
	<div class="quick-connect">
		<div class="small-space"></div>
		{#if phase === 'showing' || phase === 'awaiting-send'}
			<CodeWithQr {code} expires={expiresAt} kind="q" qrSize={208} codeSize={28} testid="qc-code" />

			<p class="small-text no-margin">
				{$_(
					phase === 'awaiting-send'
						? 'quickConnect.deviceConnected'
						: 'quickConnect.waitingForDevice'
				)}
			</p>

			<nav class="no-space no-margin qc-actions">
				{#if phase === 'awaiting-send'}
					<button class="primary" onclick={send}>
						<i>send</i>
						<span>{$_('quickConnect.send')}</span>
					</button>
				{/if}
				<button class="secondary" type="button" onclick={cancel}>
					{$_('cancel')}
				</button>
			</nav>
		{:else if phase === 'sent'}
			<nav class="horizontal no-margin">
				<i class="primary-text">check_circle</i>
				<span>{$_('quickConnect.sent')}</span>
			</nav>
			<nav class="no-space">
				<button class="secondary" type="button" onclick={() => void cancel()}>
					{$_('quickConnect.done')}
				</button>
			</nav>
		{/if}
	</div>
{/if}

<style>
	nav.qc-actions {
		gap: 1em;
	}

	.quick-connect-tv {
		flex-wrap: nowrap;
		align-items: center;
		gap: 0.5rem;
		margin: 0;
		padding: 0 !important;
	}

	.quick-connect-tv .field {
		flex: 1 1 0;
		min-width: 0;
		margin: 0;
	}

	.quick-connect-tv button {
		flex: none;
		margin: 0;
	}

	.quick-connect {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		align-items: flex-start;
	}

	.error-text {
		color: var(--error);
	}
</style>
