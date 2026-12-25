<script lang="ts">
	import { onMount as onMountBack } from 'svelte';
	import { registerBack } from './nav';
	import { onDestroy, onMount, tick } from 'svelte';
	import * as comlink from 'comlink';
	import { solveChallenge } from 'altcha-lib';
	import type { Solution, Challenge } from 'altcha-lib/types';
	import { deriveKey } from 'altcha-lib/algorithms/web/pbkdf2';
	import { _ } from '#lib/i18n/index';
	import { loginUserBackend, type DerivePassword } from '#lib/api/backend/index';
	import { backendFetch } from '#lib/api/backend/request';
	import { cancelAddingAccount, completeSignIn, syncAuthTokenFromCloud } from '#lib/auth';
	import CodeWithQr from '#lib/components/CodeWithQr.svelte';
	import QuickConnectDisplay from '#lib/components/QuickConnectDisplay.svelte';
	import { isOwnBackend } from '#lib/shared/index';
	import { markChosen } from '#lib/newui/state';
	import { listProfiles } from '#lib/profiles/store';
	import Keyboard from './Keyboard.svelte';
	import Keypad from './Keypad.svelte';
	import MarkLogo from './MarkLogo.svelte';

	// Signing in on a TV: a code this device shows and a signed-in device
	// approves, or a username and password typed on the on-screen keyboard.
	let { adding, oncancel }: { adding: boolean; oncancel: () => void } = $props();

	const codeAvailable = !!isOwnBackend()?.quickConnect;
	const captchaDisabled = !!isOwnBackend()?.captchaDisabled;

	let mode = $state<'code' | 'password'>(codeAvailable ? 'code' : 'password');
	let field = $state<'username' | 'password'>('username');
	let username = $state('');
	let password = $state('');
	let twoFactor = $state(false);
	let failed = $state(false);
	let busy = $state(false);

	// Neither change of view moves focus by itself. The keypad of the second factor focuses its own.
	let view: HTMLElement | undefined = $state();
	$effect(() => {
		if (twoFactor) return;
		const first = mode === 'password' ? '.tv-kbd .tv-key' : '.tv-actions button';
		void tick().then(() => view?.querySelector<HTMLElement>(first)?.focus({ preventScroll: true }));
	});

	const typed = {
		get value() {
			return field === 'username' ? username : password;
		},
		set value(next: string) {
			if (field === 'username') username = next;
			else password = next;
		}
	};

	let worker: Worker | undefined;
	let derivePassword: DerivePassword | undefined;
	type CaptchaPayload = { solution: Solution; challenge: Challenge };
	let captcha = $state<'idle' | 'solving' | 'solved' | 'error'>('idle');
	let captchaPayload: CaptchaPayload | null = null;
	let captchaRequest: Promise<void> | null = null;

	onMount(() => {
		worker = new Worker(new URL('../workers/derivePassword.ts', import.meta.url), {
			type: 'module'
		});
		derivePassword = (comlink.wrap(worker) as unknown as { derivePassword: DerivePassword })
			.derivePassword;
		if (mode === 'password') void solveCaptcha();
	});

	onDestroy(() => worker?.terminate());

	// A TV spends minutes on the proof of work; it starts when the password form is asked for.
	function solveCaptcha(): Promise<void> {
		if (captchaDisabled) {
			captcha = 'solved';
			return Promise.resolve();
		}
		if (captchaRequest) return captchaRequest;
		captcha = 'solving';
		captchaPayload = null;
		captchaRequest = (async () => {
			try {
				const resp = await backendFetch('/api/captcha');
				const challenge = await resp.json();
				if (Object.keys(challenge).length === 0) {
					captcha = 'solved';
					return;
				}
				const solution = await solveChallenge({ challenge, deriveKey });
				if (!solution) {
					captcha = 'error';
					return;
				}
				captchaPayload = { solution, challenge };
				captcha = 'solved';
			} catch {
				captcha = 'error';
			}
		})().finally(() => {
			captchaRequest = null;
		});
		return captchaRequest;
	}

	function showPassword() {
		mode = 'password';
		field = 'username';
		failed = false;
		void solveCaptcha();
	}

	function showCode() {
		mode = 'code';
		twoFactor = false;
	}

	function connected() {
		// A fresh start on the new profile's own storage.
		markChosen();
		location.reload();
	}

	async function submit(token?: string) {
		if (field === 'username' && !twoFactor) {
			if (username.trim()) field = 'password';
			return;
		}
		if (busy || !derivePassword || !password) return;
		if (captcha !== 'solved') return;
		busy = true;
		failed = false;
		try {
			const result = await loginUserBackend(
				username.trim(),
				password,
				captchaPayload,
				derivePassword,
				token
			);
			if (result === 'success') {
				await completeSignIn();
				await syncAuthTokenFromCloud();
				markChosen();
				location.reload();
				return;
			}
			if (result === 'two_factor_required') twoFactor = true;
			else failed = true;
		} catch {
			failed = true;
		} finally {
			busy = false;
			password = twoFactor ? password : '';
			captchaPayload = null;
			if (!twoFactor) void solveCaptcha();
		}
	}

	function cancel() {
		if (adding) {
			cancelAddingAccount();
			location.reload();
			return;
		}
		oncancel();
	}

	function back(): boolean {
		if (twoFactor) {
			twoFactor = false;
			password = '';
			return true;
		}
		if (mode === 'password' && codeAvailable) {
			showCode();
			return true;
		}
		// A saved profile signing in again came from the picker: Back returns to it.
		if (adding || listProfiles().length > 1) {
			cancel();
			return true;
		}
		return false;
	}

	onMountBack(() => registerBack(back));
</script>

<div class="tv-signin" bind:this={view}>
	<div class="tv-picker-logo"><MarkLogo size={72} /></div>

	{#if mode === 'code'}
		<div class="tv-signin-body">
			<div class="tv-signin-title">{adding ? $_('newUi.addProfile') : $_('newUi.signIn')}</div>
			<QuickConnectDisplay onConnected={connected}>
				{#snippet view({ phase, code, expires })}
					{#if phase === 'showing'}
						<CodeWithQr
							tv
							{code}
							{expires}
							kind="q"
							dashed
							qrSize={440}
							codeSize={120}
							ringSize={56}
							testid="tv-signin-code"
						/>
					{:else if phase === 'error'}
						<div class="tv-signin-line tv-error">{$_('quickConnect.generateFailed')}</div>
					{:else if phase === 'success'}
						<div class="tv-signin-line">{$_('quickConnect.success')}</div>
					{:else}
						<div class="tv-signin-line tv-muted">{$_('quickConnect.connecting')}</div>
					{/if}
				{/snippet}
			</QuickConnectDisplay>
			<div class="tv-actions">
				<button class="tv-button" onclick={showPassword}>{$_('loginWithPassword')}</button>
				{#if adding}
					<button class="tv-button tv-button-quiet" onclick={cancel}>{$_('cancel')}</button>
				{/if}
			</div>
		</div>
	{:else if twoFactor}
		<div class="tv-center-stage">
			<Keypad
				length={6}
				title={$_('twoFactor.title')}
				error={failed ? $_('twoFactor.loginFailed') : ''}
				onsubmit={(pin) => submit(pin)}
				oncancel={() => back()}
			/>
		</div>
	{:else}
		<div class="tv-signin-form">
			<div class="tv-field-stack">
				<button
					class="tv-field"
					class:tv-field-on={field === 'username'}
					onclick={() => (field = 'username')}
				>
					<span class="tv-field-label">{$_('username')}</span>
					<span class="tv-field-value"
						>{username}{#if field === 'username'}<span class="tv-caret"></span>{/if}</span
					>
				</button>
				<button
					class="tv-field"
					class:tv-field-on={field === 'password'}
					onclick={() => (field = 'password')}
				>
					<span class="tv-field-label">{$_('password')}</span>
					<span class="tv-field-value"
						>{'•'.repeat(password.length)}{#if field === 'password'}<span class="tv-caret"
							></span>{/if}</span
					>
				</button>
				<div class="tv-signin-line" class:tv-error={failed || captcha === 'error'}>
					{#if failed}{$_('invalidPassword')}
					{:else if captcha === 'error'}{$_('quickConnect.generateFailed')}
					{:else if captcha === 'solving'}{$_('tv.preparing')}{/if}
				</div>
				<div class="tv-actions">
					{#if codeAvailable}
						<button class="tv-button tv-button-quiet" onclick={showCode}>{$_('newUi.code')}</button>
					{/if}
					{#if adding}
						<button class="tv-button tv-button-quiet" onclick={cancel}>{$_('cancel')}</button>
					{/if}
				</div>
			</div>
			<Keyboard
				full
				bind:value={typed.value}
				submitLabel={field === 'username' ? $_('tv.next') : $_('login')}
				onsubmit={() => submit()}
			/>
		</div>
	{/if}
</div>
