<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { createUserBackend, loginUserBackend, type DerivePassword } from '#lib/api/backend/index';
	import { backendFetch } from '#lib/api/backend/request';
	import {
		cancelAddingAccount,
		completeSignIn,
		isAddingAccount,
		readAddingAccountOrigin,
		syncAuthTokenFromCloud
	} from '#lib/auth';
	import { materialiousBackendStore } from '#lib/store';
	import PageLoading from '#lib/components/PageLoading.svelte';
	import { _ } from '#lib/i18n/index';
	import { isOwnBackend } from '#lib/shared/index';
	import * as comlink from 'comlink';
	import { onMount, onDestroy } from 'svelte';
	import PasswordStrength from '#lib/components/PasswordStrength.svelte';
	import QuickConnectReceiver from '#lib/components/QuickConnectReceiver.svelte';
	import QuickConnectDisplay from '#lib/components/QuickConnectDisplay.svelte';
	import { isFileOrigin } from '#lib/backend';
	import { solveChallenge } from 'altcha-lib';
	import type { Solution, Challenge } from 'altcha-lib/types';
	import { deriveKey } from 'altcha-lib/algorithms/web/pbkdf2';
	import { isAndroidTv } from '#lib/utils';
	import { PinInput } from 'melt/builders';
	import { USERNAME_TAKEN } from '#lib/auth/userCreateError';
	import { newInterfaceActive } from '#lib/newui/state';
	import { takePendingLink } from '#lib/qr/pendingLink';
	import { get } from 'svelte/store';

	const registrationAllowed = $derived(!!isOwnBackend()?.registrationAllowed);
	const captchaDisabled = $derived(!!isOwnBackend()?.captchaDisabled);

	let needToRegister = $state(false);
	// A TV has no keyboard worth typing a code on: the Android TV app asks for one,
	// the Samsung app (file://) shows its own.
	// The new interface adds a profile the way the TV does: this device shows a
	// code and a signed-in device approves it.
	// Every sign-in on the new interface draws the same card: adding a profile shows
	// this device's own code, a plain sign-in takes a code from a signed-in device.
	const newUi = get(newInterfaceActive) && !import.meta.env.TIZEN_BUILD;
	const newUiAdding = isAddingAccount() && newUi;
	let AddProfile = $state<typeof import('#lib/newui/AddProfile.svelte').default | null>(null);
	$effect(() => {
		if (newUi && !import.meta.env.TIZEN_BUILD && !AddProfile) {
			void import('#lib/newui/AddProfile.svelte').then((module) => (AddProfile = module.default));
		}
	});
	const showsOwnCode = isFileOrigin() || newUiAdding;
	let quickConnectMode = $state((isAndroidTv() || showsOwnCode) && !!isOwnBackend()?.quickConnect);

	let username = $state('');
	let rawPassword = $state('');
	let twoFactorRequired = $state(false);
	let twoFactorToken = $state('');
	const twoFactorPin = new PinInput({
		maxLength: 6,
		type: 'numeric',
		value: () => twoFactorToken,
		onValueChange: (value) => (twoFactorToken = value)
	});

	type CaptchaPayload = { solution: Solution; challenge: Challenge };
	let captchaPayload = $state<CaptchaPayload | null>(null);
	let captchaState = $state<'idle' | 'solving' | 'solved' | 'error'>('idle');
	let captchaRequest: Promise<boolean> | null = null;

	let worker: Worker | undefined;
	let derivePassword: DerivePassword;

	let isLoading = $state(false);

	// Set when Settings started this sign-in with "Add account": the account in
	// use stays signed in until this one succeeds, so the way back must not
	// leave a profile behind.
	const addingAccount = isAddingAccount();

	async function cancel() {
		if (isLoading) return;
		cancelAddingAccount();

		const returning = readAddingAccountOrigin();
		if (!returning) {
			await goto(resolve('/(app)'), { replace: true });
			return;
		}

		// The way back is the app itself: no page reload, the account in use
		// never left it.
		await goto(returning, { replace: true });
	}

	onMount(() => {
		worker = new Worker(new URL('../../../../lib/workers/derivePassword.ts', import.meta.url), {
			type: 'module'
		});
		const workerApi = comlink.wrap(worker);

		derivePassword = (workerApi as any).derivePassword as DerivePassword;

		// Its proof of work takes a TV minutes of the one thread the page has: the TV
		// app solves it when the password form is asked for, not before.
		if (!showsOwnCode || !quickConnectMode) void solveCaptchaChallenge();
		return materialiousBackendStore.subscribe(cancelTwoFactor);
	});

	onDestroy(() => worker?.terminate());

	function cancelTwoFactor() {
		twoFactorRequired = false;
		twoFactorToken = '';
		rawPassword = '';
		failed = false;
	}

	function solveCaptchaChallenge(): Promise<boolean> {
		if (captchaDisabled) {
			return Promise.resolve(true);
		}
		if (captchaRequest) return captchaRequest;

		captchaPayload = null;
		captchaState = 'solving';

		captchaRequest = (async () => {
			try {
				const resp = await backendFetch('/api/captcha');
				const challenge = await resp.json();

				// If the remote backend has captcha disabled, it returns an empty body.
				if (Object.keys(challenge).length === 0) {
					captchaState = 'solved';
					return true;
				}

				const solution = await solveChallenge({ challenge, deriveKey });

				if (!solution) {
					captchaState = 'error';
					return false;
				}

				captchaPayload = {
					solution,
					challenge
				};
				captchaState = 'solved';
				return true;
			} catch {
				captchaState = 'error';
				return false;
			}
		})().finally(() => {
			captchaRequest = null;
		});
		return captchaRequest;
	}

	async function getQuickConnectCaptcha() {
		if (captchaDisabled) return { verified: true, payload: null };
		if (captchaState !== 'solved') await solveCaptchaChallenge();
		return { verified: captchaState === 'solved', payload: captchaPayload };
	}

	let failed = $state(false);
	let registrationError = $state<'username_taken' | 'failed'>('failed');

	async function onLogin(event: Event) {
		event.preventDefault();

		if (isLoading || !derivePassword) return;
		isLoading = true;
		failed = false;
		registrationError = 'failed';
		// The check starts with the page and takes seconds on a slow phone: a sign-in sent before
		// it ends waits for it.
		if (captchaState !== 'solved' && !(await solveCaptchaChallenge())) {
			isLoading = false;
			return;
		}
		try {
			const result = needToRegister
				? await createUserBackend(username, rawPassword, captchaPayload, derivePassword)
				: await loginUserBackend(
						username,
						rawPassword,
						captchaPayload,
						derivePassword,
						twoFactorRequired ? twoFactorToken : undefined
					);
			if (result === 'success') {
				cancelTwoFactor();
				// The Invidious link lives in the account profile, not in this
				// browser, so a fresh device has to read it back after signing in.
				registerAccount();
				await syncAuthTokenFromCloud();
				await goAfterSignIn();
				return;
			}
			if (result === 'two_factor_required') twoFactorRequired = true;
			else {
				failed = true;
				if (needToRegister) registrationError = result;
			}
		} catch {
			failed = true;
			if (needToRegister) registrationError = 'failed';
		} finally {
			isLoading = false;
			twoFactorToken = '';
		}
		void solveCaptchaChallenge();
	}

	/** Books the account that has just signed in, finishing an "Add account" when one is in progress. */
	function registerAccount() {
		completeSignIn();
	}

	function onQuickConnected() {
		void goAfterSignIn();
	}

	/** Home, or the `/link` address that was opened before signing in. */
	function goAfterSignIn() {
		const pending = takePendingLink();
		return goto(`${pending ? resolve('/(app)/link') : resolve('/(app)')}${pending ?? ''}`, {
			replace: true
		});
	}
</script>

{#if newUi}
	{#if AddProfile}
		<AddProfile
			title={addingAccount ? $_('newUi.addProfile') : $_('newUi.signIn')}
			loading={isLoading}
			codeMode={showsOwnCode ? 'display' : 'receive'}
			getCaptcha={getQuickConnectCaptcha}
			oncaptchaused={() => void solveCaptchaChallenge()}
			captchaFailed={captchaState === 'error' && !captchaDisabled}
			onretryCaptcha={() => void solveCaptchaChallenge()}
			tab={quickConnectMode ? 'code' : 'password'}
			codeAvailable={!!isOwnBackend()?.quickConnect}
			ontab={(tab) => {
				if (tab === 'code') {
					cancelTwoFactor();
					quickConnectMode = true;
				} else {
					quickConnectMode = false;
					void solveCaptchaChallenge();
				}
			}}
			bind:username
			bind:password={rawPassword}
			{twoFactorRequired}
			bind:twoFactorToken
			{needToRegister}
			{registrationAllowed}
			error={!failed
				? ''
				: needToRegister
					? $_(registrationError === USERNAME_TAKEN ? 'usernameTaken' : 'registrationFailed')
					: $_(twoFactorRequired ? 'twoFactor.loginFailed' : 'invalidPassword')}
			canCancel={addingAccount}
			onsubmit={onLogin}
			oncancel={cancel}
			ontoggleRegister={() => {
				needToRegister = !needToRegister;
				cancelTwoFactor();
			}}
			oncancelTwoFactor={cancelTwoFactor}
			onconnected={onQuickConnected}
		/>
	{/if}
{:else if isLoading}
	<PageLoading />
{:else}
	<nav class="center-align">
		<article class="padding left-align login-card">
			{#if isOwnBackend()?.quickConnect}
				<div class="tabs login-tabs" role="tablist" aria-label={$_('login')}>
					<a
						id="password-login-tab"
						href="#password"
						role="tab"
						aria-controls="password-login"
						aria-selected={!quickConnectMode}
						class:active={!quickConnectMode}
						onclick={(event) => {
							event.preventDefault();
							quickConnectMode = false;
							void solveCaptchaChallenge();
						}}>{$_('loginWithPassword')}</a
					>
					<a
						id="quick-connect-login-tab"
						href="#quick-connect"
						role="tab"
						aria-controls="quick-connect-login"
						aria-selected={quickConnectMode}
						class:active={quickConnectMode}
						onclick={(event) => {
							event.preventDefault();
							cancelTwoFactor();
							quickConnectMode = true;
						}}>{$_('loginWithQuickConnect')}</a
					>
				</div>
				<div class="space"></div>
			{/if}
			{#if !quickConnectMode}
				<div
					id="password-login"
					role={isOwnBackend()?.quickConnect ? 'tabpanel' : undefined}
					aria-labelledby={isOwnBackend()?.quickConnect ? 'password-login-tab' : undefined}
				>
					<h5>
						{$_(needToRegister ? 'createAccount' : 'login')}
					</h5>

					<form onsubmit={onLogin}>
						<div
							class="field label prefix surface-container-highest"
							class:invalid={failed && needToRegister}
						>
							<i>person</i>
							<input
								bind:value={username}
								id="username"
								name="username"
								type="text"
								disabled={twoFactorRequired}
								required
							/>
							<label for="username">{$_('username')}</label>
							{#if failed && needToRegister}
								<output class="invalid"
									>{$_(
										registrationError === USERNAME_TAKEN ? 'usernameTaken' : 'registrationFailed'
									)}</output
								>
							{/if}
						</div>
						<div
							class="field label prefix surface-container-highest"
							class:invalid={failed && !needToRegister}
						>
							<i>password</i>
							<input
								bind:value={rawPassword}
								id="password"
								name="password"
								type="password"
								disabled={twoFactorRequired}
								required
							/>
							<label for="password">{$_('password')}</label>
							{#if failed && !needToRegister}
								<output class="invalid"
									>{$_(twoFactorRequired ? 'twoFactor.loginFailed' : 'invalidPassword')}</output
								>
							{/if}
						</div>

						{#if twoFactorRequired}
							{#if !isAndroidTv()}
								<span id="two-factor-code-label">{$_('twoFactor.code')}</span>
							{/if}
							<div class="row wrap" class:no-margin={!isAndroidTv()}>
								{#if isAndroidTv()}
									<div class="field label prefix surface-container-highest max no-margin">
										<i>security</i>
										<input
											id="login-two-factor"
											bind:value={twoFactorToken}
											type="text"
											inputmode="numeric"
											autocomplete="one-time-code"
											pattern={'[0-9]{6}'}
											minlength="6"
											maxlength="6"
											placeholder=" "
											required
										/>
										<label for="login-two-factor">{$_('twoFactor.code')}</label>
									</div>
								{:else}
									<div class="max two-factor-code">
										<div
											{...twoFactorPin.root}
											class="two-factor-pin"
											role="group"
											aria-labelledby="two-factor-code-label"
										>
											{#each twoFactorPin.inputs as input, index (index)}
												<div
													class="field border surface-container-highest no-margin two-factor-digit"
												>
													<input
														{...input}
														value={twoFactorToken[index] ?? ''}
														aria-label={`${$_('twoFactor.code')} ${index + 1}`}
														autocomplete={index === 0 ? 'one-time-code' : 'off'}
														pattern="[0-9]"
														required
													/>
												</div>
											{/each}
										</div>
									</div>
								{/if}
								<button type="button" class="secondary" onclick={cancelTwoFactor}
									>{$_('cancel')}</button
								>
							</div>
						{/if}

						<PasswordStrength password={rawPassword} show={needToRegister} />

						<nav class="right-align">
							{#if addingAccount}
								<button type="button" class="secondary" onclick={cancel}>
									<span>{$_('cancel')}</span>
								</button>
							{/if}
							<span class="registration-toggle">
								<button
									type="button"
									class="secondary"
									disabled={!registrationAllowed || twoFactorRequired}
									onclick={() => {
										needToRegister = !needToRegister;
										cancelTwoFactor();
									}}
								>
									<span>{$_(!needToRegister ? 'needRegister' : 'needLogin')}</span>
								</button>
								{#if !registrationAllowed}
									<div class="tooltip bottom">{$_('registrationDisabled')}</div>
								{/if}
							</span>
							<button type="submit">
								<i>done</i>
								<span>{$_(needToRegister ? 'createAccount' : 'login')}</span>
							</button>
						</nav>
					</form>
				</div>
			{:else}
				<div id="quick-connect-login" role="tabpanel" aria-labelledby="quick-connect-login-tab">
					<h5>{$_('quickConnect.title')}</h5>
					{#if showsOwnCode}
						<QuickConnectDisplay onConnected={onQuickConnected} />
					{:else}
						<QuickConnectReceiver
							onConnected={onQuickConnected}
							getCaptcha={getQuickConnectCaptcha}
							onCaptchaUsed={() => void solveCaptchaChallenge()}
						/>
					{/if}
				</div>
			{/if}
			{#if !captchaDisabled}
				<div class="space"></div>
				<div class="surface-container-highest center-align small-padding max">
					{#if captchaState === 'solving'}
						<div class="center-align middle-align horizontal">
							<progress class="circle indeterminate small" value="50" max="100"></progress>
							<span class="small-text">{$_('verifyingCaptcha')}</span>
						</div>
					{:else if captchaState === 'solved'}
						<div class="center-align horizontal">
							<i class="primary-text">check_circle</i>
							<span>{$_('captchaVerified')}</span>
						</div>
					{:else if captchaState === 'error'}
						<div class="center-align horizontal">
							<i class="red-text">error</i>
							<span>{$_('captchaFailed')}</span>
							<button
								type="button"
								class="chip circle small red-text"
								onclick={solveCaptchaChallenge}
							>
								<i>refresh</i>
							</button>
						</div>
					{/if}
				</div>
			{/if}
		</article>
	</nav>
{/if}

<style>
	.login-tabs a {
		flex: 1 1 0;
		min-width: 0;
		white-space: normal;
		text-align: center;
		line-height: 1.2;
	}

	.login-card {
		width: 100%;
		max-width: 440px;
	}

	.two-factor-code {
		min-width: min(100%, 15rem);
	}

	.two-factor-pin {
		display: flex;
		gap: 0.5rem;
	}

	.two-factor-digit {
		flex: 1;
		min-width: 0;
	}

	.two-factor-digit input {
		padding-inline: 0;
		text-align: center;
	}

	.registration-toggle {
		position: relative;
		display: inline-flex;
	}
</style>
