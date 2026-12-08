<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { onDestroy, onMount } from 'svelte';
	import {
		cancelQuickConnectSession,
		createQuickConnectPairing,
		fetchQuickConnectCredentials,
		getQuickConnectStatus,
		applyQuickConnectCredentials,
		openQuickConnectCredentials,
		type QuickConnectCredentials
	} from '#lib/api/backend/quickconnect';
	import { registerSignedInProfile, syncAuthTokenFromCloud } from '#lib/auth';

	// The sign-in for a device nobody types on (the TV app): it shows a code of
	// its own, a signed-in device sends the credentials to it, and it opens them
	// with the key it made for that code.
	interface Props {
		onConnected?: (credentials: QuickConnectCredentials) => void;
	}

	let { onConnected = () => {} }: Props = $props();

	let phase = $state<'starting' | 'showing' | 'success' | 'error'>('starting');
	let code = $state('');

	let keypair: { publicKey: Uint8Array; privateKey: Uint8Array } | null = null;
	let deadline = 0;
	let pollTimer: ReturnType<typeof setInterval> | undefined;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;
	let destroyed = false;
	let polling = false;

	async function start() {
		stopPolling();
		phase = 'starting';
		code = '';
		keypair = null;

		const result = await createQuickConnectPairing();
		if (destroyed) return;
		if (result.status !== 'ok') return fail();

		code = result.code;
		keypair = result.keypair;
		deadline = new Date(result.expires).getTime();
		phase = 'showing';
		pollTimer = setInterval(() => void poll(), 2500);
	}

	function fail() {
		phase = 'error';
		clearTimeout(retryTimer);
		retryTimer = setTimeout(() => void start(), 5000);
	}

	async function poll() {
		if (polling || !keypair) return;
		polling = true;
		try {
			const cipher = await fetchQuickConnectCredentials(code);
			if (cipher) {
				const credentials = await openQuickConnectCredentials(
					cipher,
					keypair.publicKey,
					keypair.privateKey
				);
				if (credentials) {
					stopPolling();
					phase = 'success';
					applyQuickConnectCredentials(credentials);
					registerSignedInProfile();
					await syncAuthTokenFromCloud();
					onConnected(credentials);
					return;
				}
			}

			const status = Date.now() > deadline ? null : await getQuickConnectStatus(code);
			if (!status && !destroyed) void start();
		} finally {
			polling = false;
		}
	}

	function stopPolling() {
		if (pollTimer) clearInterval(pollTimer);
		pollTimer = undefined;
	}

	onMount(() => void start());

	onDestroy(() => {
		destroyed = true;
		stopPolling();
		clearTimeout(retryTimer);
		if (code && phase === 'showing') void cancelQuickConnectSession(code);
	});
</script>

<div class="space"></div>

<div class="center-align">
	{#if phase === 'showing'}
		<div class="code" aria-live="polite">
			{#each code.split('') as char, index (index)}
				<span class="code-char">{char}</span>
			{/each}
		</div>
		<p class="small-text no-margin hint-text">{$_('quickConnect.tvCodeLocation')}</p>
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

<style>
	.code {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		margin-bottom: 1rem;
	}

	.code-char {
		display: inline-block;
		width: 2.5rem;
		margin: 0.25rem;
		padding: 0.5rem 0;
		text-align: center;
		font-size: 2rem;
		font-family: monospace;
		border: 0.0625rem solid var(--outline-variant);
		border-radius: var(--border-radius);
		background-color: var(--surface-container-highest);
		color: var(--on-surface);
	}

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
