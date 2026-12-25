<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { onDestroy, onMount, type Snippet } from 'svelte';
	import {
		cancelQuickConnectSession,
		createQuickConnectPairing,
		fetchQuickConnectCredentials,
		getQuickConnectStatus,
		applyQuickConnectCredentials,
		openQuickConnectCredentials,
		type QuickConnectCredentials
	} from '#lib/api/backend/quickconnect';
	import { completeSignIn, syncAuthTokenFromCloud } from '#lib/auth';
	import { pageHidden, whenVisible } from '#lib/qr/linkOrigin';
	import { startRenewal, type Renewal } from '#lib/qr/renewal';
	import CodeWithQr from './CodeWithQr.svelte';

	// The sign-in for a device nobody types on (the TV app): it shows a code of
	// its own, a signed-in device sends the credentials to it, and it opens them
	// with the key it made for that code. The code is replaced by a fresh one
	// when it runs out, with nobody asking; the QR code beside it opens the same
	// sign-in on a phone (`/link`).
	interface Props {
		onConnected?: (credentials: QuickConnectCredentials) => void;
		/** Draws the code instead of the default markup; the pairing logic stays here. */
		view?: Snippet<
			[{ phase: 'starting' | 'showing' | 'success' | 'error'; code: string; expires: number }]
		>;
	}

	let { onConnected = () => {}, view }: Props = $props();

	let phase = $state<'starting' | 'showing' | 'success' | 'error'>('starting');
	let code = $state('');
	let expires = $state(0);

	type Pairing = {
		code: string;
		expires: number;
		keypair: { publicKey: Uint8Array; privateKey: Uint8Array };
	};

	let keypair: Pairing['keypair'] | null = null;
	let pollTimer: ReturnType<typeof setInterval> | undefined;
	let renewal: Renewal | undefined;
	let polling = false;
	let done = false;

	async function mint(): Promise<Pairing | null> {
		const result = await createQuickConnectPairing();
		if (result.status !== 'ok') return null;
		return {
			code: result.code,
			keypair: result.keypair,
			expires: new Date(result.expires).getTime()
		};
	}

	function show(next: Pairing) {
		// The code being replaced is no longer on screen: it must not stay open.
		if (code) void cancelQuickConnectSession(code);
		code = next.code;
		keypair = next.keypair;
		expires = next.expires;
		phase = 'showing';
		startPolling();
	}

	async function poll() {
		if (polling || !keypair || done || pageHidden()) return;
		polling = true;
		const polled = code;
		try {
			const cipher = await fetchQuickConnectCredentials(polled);
			if (polled !== code) return;
			if (cipher) {
				const credentials = await openQuickConnectCredentials(
					cipher,
					keypair.publicKey,
					keypair.privateKey
				);
				if (credentials) {
					done = true;
					stopPolling();
					renewal?.stop();
					phase = 'success';
					applyQuickConnectCredentials(credentials);
					await completeSignIn();
					await syncAuthTokenFromCloud();
					onConnected(credentials);
					return;
				}
			}

			// The server forgot the code before its time: another one is needed now.
			const status = await getQuickConnectStatus(polled);
			if (!status && polled === code && !done) renewal?.renewNow();
		} finally {
			polling = false;
		}
	}

	function startPolling() {
		stopPolling();
		pollTimer = setInterval(() => void poll(), 2500);
	}

	function stopPolling() {
		if (pollTimer) clearInterval(pollTimer);
		pollTimer = undefined;
	}

	onMount(() => {
		renewal = startRenewal({
			mint,
			onCode: show,
			onDiscard: (late) => void cancelQuickConnectSession(late.code),
			onFail: () => {
				if (!code) phase = 'error';
			},
			hidden: pageHidden,
			leadMs: 1500
		});
		const stopWatching = whenVisible(() => renewal?.wake());
		return stopWatching;
	});

	onDestroy(() => {
		done = true;
		stopPolling();
		renewal?.stop();
		if (code && phase === 'showing') void cancelQuickConnectSession(code);
	});
</script>

{#if view}
	{@render view({ phase, code, expires })}
{:else}
	<div class="space"></div>

	<div class="center-align">
		{#if phase === 'showing'}
			<CodeWithQr {code} {expires} kind="q" qrSize={220} codeSize={32} />
		{:else if phase === 'success'}
			<div class="status">
				<i class="primary-text">check_circle</i>
				<span>{$_('quickConnect.success')}</span>
			</div>
		{:else if phase === 'error'}
			<p class="error-text">{$_('quickConnect.generateFailed')}</p>
		{:else}
			<div class="status">
				<progress class="circle indeterminate small"></progress>
				<span>{$_('quickConnect.connecting')}</span>
			</div>
		{/if}
	</div>
{/if}

<style>
	.status {
		text-align: center;
	}

	.error-text {
		color: var(--error);
	}

	.hint-text {
		color: var(--on-surface-variant);
		white-space: normal;
		overflow-wrap: anywhere;
		text-align: center;
	}
</style>
