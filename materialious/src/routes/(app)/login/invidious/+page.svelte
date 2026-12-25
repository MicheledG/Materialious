<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { _ } from '#lib/i18n/index';
	import { isAndroidTv } from '#lib/utils';
	import PageLoading from '#lib/components/PageLoading.svelte';
	import {
		cancelAddingAccount,
		clearCaches,
		finishAddingAccount,
		goToInvidiousLogin,
		isAddingAccount,
		placeSignedInCredential,
		readAddingAccountOrigin,
		completeSignIn,
		openSignedIn
	} from '#lib/auth';
	import { invidiousKey } from '#lib/profiles/credentialKeys';
	import { get } from 'svelte/store';
	import { invidiousAuthStore, invidiousInstanceStore } from '#lib/store';
	import {
		loginInvidiousWithPassword,
		supportsInvidiousPasswordLogin
	} from '#lib/api/invidious/login';
	import { addOrUpdateKeyValue } from '#lib/api/backend/keyvalue';
	import { isMaterialiousAccountActive } from '#lib/backend';
	import type { InvidiousLoginError } from '@materialious/shared/invidious';
	import { newInterfaceActive } from '#lib/newui/state';

	let username = $state('');
	let password = $state('');
	let pending = $state(false);
	let loginError = $state<InvidiousLoginError | null>(null);
	const passwordSupported = supportsInvidiousPasswordLogin();
	const tokenSupported = !isAndroidTv();
	let method = $state<'token' | 'password'>(tokenSupported ? 'token' : 'password');

	// Set when Settings started this sign-in with "Add account": the account in
	// use stays signed in until this one succeeds.
	const addingAccount = isAddingAccount();

	async function cancel() {
		if (!addingAccount) {
			await goto(resolve('/(app)'));
			return;
		}

		cancelAddingAccount();
		await goto(readAddingAccountOrigin() ?? resolve('/(app)'), { replace: true });
	}

	function selectMethod(selected: 'token' | 'password') {
		if (pending || (selected === 'token' && !tokenSupported)) return;
		method = selected;
		loginError = null;
		password = '';
	}

	function handleTabKey(event: KeyboardEvent) {
		let selected: 'token' | 'password';
		if (event.key === 'Home') selected = 'token';
		else if (event.key === 'End') selected = 'password';
		else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
			selected = method === 'token' ? 'password' : 'token';
		} else return;
		event.preventDefault();
		selectMethod(selected);
		document.getElementById(`invidious-${selected}-tab`)?.focus();
	}

	async function passwordLogin(event: SubmitEvent) {
		event.preventDefault();
		if (pending || !passwordSupported || !$invidiousInstanceStore) return;
		const instance = $invidiousInstanceStore;
		pending = true;
		loginError = null;
		try {
			const result = await loginInvidiousWithPassword({ instance, username, password });
			if (!result.ok) {
				loginError = result.error;
				return;
			}
			if ($invidiousInstanceStore !== instance) return;
			if (isMaterialiousAccountActive()) {
				await addOrUpdateKeyValue('authToken', JSON.stringify(result.session));
			}
			if ($invidiousInstanceStore !== instance) return;
			invidiousAuthStore.set(result.session);
			// The account in use keeps its live keys: the new session goes to
			// the reserved profile's slot, which then takes over.
			placeSignedInCredential(invidiousKey, get(invidiousAuthStore));
			finishAddingAccount();
			// A plain sign-in, or a pending one that left nothing to take over.
			await completeSignIn();
			clearCaches();
			await openSignedIn(resolve('/(app)'));
		} catch {
			loginError = 'network';
		} finally {
			password = '';
			pending = false;
		}
	}

	// The new interface draws the same sign-in as a stock card; it loads on demand.
	let InvidiousLogin = $state<typeof import('#lib/newui/InvidiousLogin.svelte').default | null>(
		null
	);
	$effect(() => {
		if ($newInterfaceActive && !import.meta.env.TIZEN_BUILD && !InvidiousLogin) {
			void import('#lib/newui/InvidiousLogin.svelte').then(
				(module) => (InvidiousLogin = module.default)
			);
		}
	});

	async function tokenLogin() {
		if (pending || !tokenSupported || !$invidiousInstanceStore) return;
		pending = true;
		loginError = null;
		try {
			await goToInvidiousLogin();
		} catch {
			loginError = 'network';
		} finally {
			pending = false;
		}
	}
</script>

{#if $newInterfaceActive && !import.meta.env.TIZEN_BUILD}
	{#if InvidiousLogin}
		<InvidiousLogin
			{method}
			{tokenSupported}
			{passwordSupported}
			onmethod={selectMethod}
			instance={$invidiousInstanceStore}
			bind:username
			bind:password
			{loginError}
			{pending}
			oncancel={cancel}
			ontoken={tokenLogin}
			onsubmit={passwordLogin}
		/>
	{/if}
{:else if pending}
	<PageLoading />
{:else}
	<nav class="center-align">
		<article class="padding left-align login-card">
			{#if tokenSupported}
				<div class="tabs login-tabs" role="tablist" aria-label={$_('login')}>
					<a
						id="invidious-token-tab"
						href="#token"
						role="tab"
						aria-controls="invidious-token-login"
						aria-selected={method === 'token'}
						tabindex={method === 'token' ? 0 : -1}
						class:active={method === 'token'}
						onkeydown={handleTabKey}
						onclick={(event) => {
							event.preventDefault();
							selectMethod('token');
						}}>{$_('invidiousAuth.tokenTab')}</a
					>
					<a
						id="invidious-password-tab"
						href="#password"
						role="tab"
						aria-controls="invidious-password-login"
						aria-selected={method === 'password'}
						tabindex={method === 'password' ? 0 : -1}
						class:active={method === 'password'}
						onkeydown={handleTabKey}
						onclick={(event) => {
							event.preventDefault();
							selectMethod('password');
						}}>{$_('loginWithPassword')}</a
					>
				</div>
				<div class="space"></div>
			{/if}

			{#if method === 'token' && tokenSupported}
				<div id="invidious-token-login" role="tabpanel" aria-labelledby="invidious-token-tab">
					<h5>{$_('login')}</h5>
					<p class="instance">{$invidiousInstanceStore}</p>
					<nav class="right-align">
						<button type="button" class="transparent link" onclick={cancel}>{$_('cancel')}</button>
						<button type="button" disabled={!$invidiousInstanceStore} onclick={tokenLogin}>
							<i>key</i>
							<span>{$_('login')}</span>
						</button>
					</nav>
				</div>
			{:else}
				<div
					id="invidious-password-login"
					role={tokenSupported ? 'tabpanel' : undefined}
					aria-labelledby={tokenSupported ? 'invidious-password-tab' : undefined}
				>
					<h5>{$_('login')}</h5>
					<p class="instance">{$invidiousInstanceStore}</p>
					{#if passwordSupported}
						<p>{$_('invidiousAuth.registrationWarning')}</p>
						<form onsubmit={passwordLogin}>
							<div
								class="field label prefix surface-container-highest"
								class:invalid={loginError === 'credentials'}
							>
								<i>person</i>
								<input
									id="invidious-username"
									bind:value={username}
									name="username"
									type="text"
									autocomplete="username"
									placeholder=" "
									required
								/>
								<label for="invidious-username">{$_('username')}</label>
							</div>
							<div
								class="field label prefix surface-container-highest"
								class:invalid={loginError === 'credentials'}
							>
								<i>password</i>
								<input
									id="invidious-password"
									bind:value={password}
									name="password"
									type="password"
									autocomplete="current-password"
									placeholder=" "
									required
								/>
								<label for="invidious-password">{$_('password')}</label>
							</div>
							<nav class="right-align">
								<button type="button" class="transparent link" onclick={cancel}
									>{$_('cancel')}</button
								>
								<button type="submit" disabled={!$invidiousInstanceStore}>
									<i>done</i>
									<span>{$_('login')}</span>
								</button>
							</nav>
						</form>
					{:else}
						<p>{$_('invidiousAuth.passwordUnavailable')}</p>
						<nav class="right-align">
							<button type="button" class="transparent link" onclick={cancel}>{$_('cancel')}</button
							>
						</nav>
					{/if}
				</div>
			{/if}
			{#if loginError}
				<p class="error-text" role="alert">{$_(`invidiousAuth.errors.${loginError}`)}</p>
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

	.instance {
		overflow-wrap: anywhere;
	}
</style>
