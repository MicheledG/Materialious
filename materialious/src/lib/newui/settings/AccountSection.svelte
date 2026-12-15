<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import * as comlink from 'comlink';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import FileDown from '@lucide/svelte/icons/file-down';
	import FileUp from '@lucide/svelte/icons/file-up';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import LogOut from '@lucide/svelte/icons/log-out';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { _ } from '#lib/i18n/index';
	import { logout, materialiousLogout } from '#lib/auth';
	import { isYTBackend } from '#lib/backend';
	import {
		deleteUserBackend,
		resetPasswordBackend,
		type DerivePassword
	} from '#lib/api/backend/index';
	import { isOwnBackend } from '#lib/shared/index';
	import {
		disableSettingsSyncStore,
		invidiousAuthStore,
		materialiousBackendStore,
		rawMasterKeyStore
	} from '#lib/store';
	import { exportSettingsToAccount, importSettingsFromAccount } from '#lib/externalSettings/index';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Dialog from '#lib/newui/ui/dialog/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import { Separator } from '#lib/newui/ui/separator/index.js';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';
	import { Switch } from '#lib/newui/ui/switch/index.js';
	import CodeInput from './account/CodeInput.svelte';
	import PasswordMeter from './account/PasswordMeter.svelte';
	import ProfilesGroup from './account/ProfilesGroup.svelte';
	import LogoutOthersGroup from './account/LogoutOthersGroup.svelte';
	import QuickConnectGroup from './account/QuickConnectGroup.svelte';
	import TwoFactorGroup from './account/TwoFactorGroup.svelte';

	// Same handlers as the old InternalAccount.svelte; the pieces it embeds
	// (quick connect, two-factor, profiles, sign out) are stacked groups here.
	let showDeleteAccount = $state(false);
	let deletePassword = $state('');
	let isDeleting = $state(false);
	let deleteFailed = $state(false);
	let deleteTwoFactorRequired = $state(false);
	let deleteTwoFactorToken = $state('');

	function cancelDeleteAccount() {
		showDeleteAccount = false;
		deletePassword = '';
		deleteFailed = false;
		deleteTwoFactorRequired = false;
		deleteTwoFactorToken = '';
	}

	async function deleteAccount(event: SubmitEvent) {
		event.preventDefault();
		if (isDeleting || !derivePassword || !deletePassword) return;
		isDeleting = true;
		deleteFailed = false;
		try {
			const result = await deleteUserBackend(
				deletePassword,
				derivePassword,
				deleteTwoFactorRequired ? deleteTwoFactorToken : undefined
			);
			if (result === 'two_factor_required') {
				deleteTwoFactorRequired = true;
				return;
			}
			if (result !== 'success') {
				deleteFailed = true;
				deletePassword = '';
				return;
			}
			cancelDeleteAccount();
			await materialiousLogout();
		} catch {
			deleteFailed = true;
			deletePassword = '';
		} finally {
			deleteTwoFactorToken = '';
			isDeleting = false;
		}
	}

	let worker: Worker | undefined;
	let derivePassword = $state<DerivePassword>();

	onMount(() => {
		worker = new Worker(new URL('../../workers/derivePassword.ts', import.meta.url), {
			type: 'module'
		});
		const workerApi = comlink.wrap(worker);
		derivePassword = (workerApi as any).derivePassword as DerivePassword;
		return materialiousBackendStore.subscribe(cancelDeleteAccount);
	});

	onDestroy(() => worker?.terminate());

	let currentPassword = $state('');
	let newPassword = $state('');
	let confirmPassword = $state('');

	let isResetting = $state(false);
	let resetTwoFactorRequired = $state(false);
	let resetTwoFactorToken = $state('');
	let statusMessage = $state('');
	let statusType = $state<'success' | 'error' | ''>('');
	let settingsTransferMessage = $state('');
	let settingsTransferError = $state(false);

	async function transferSettings(action: 'import' | 'export') {
		settingsTransferMessage = '';
		settingsTransferError = false;
		try {
			if (action === 'import') await importSettingsFromAccount();
			else await exportSettingsToAccount();
			settingsTransferMessage = $_(
				action === 'import'
					? 'layout.settingsImportedFromAccount'
					: 'layout.settingsExportedToAccount'
			);
		} catch (error) {
			settingsTransferError = true;
			settingsTransferMessage = error instanceof Error ? error.message : String(error);
		}
	}

	async function onResetPassword(event: Event) {
		event.preventDefault();
		statusMessage = '';
		statusType = '';

		if (newPassword !== confirmPassword) {
			statusMessage = $_('layout.passwordsDoNotMatch');
			statusType = 'error';
			return;
		}

		if (!derivePassword) return;
		isResetting = true;
		const result = await resetPasswordBackend(
			currentPassword,
			newPassword,
			derivePassword,
			resetTwoFactorRequired ? resetTwoFactorToken : undefined
		).catch(() => 'failed' as const);
		isResetting = false;
		resetTwoFactorToken = '';

		if (result === 'two_factor_required') {
			resetTwoFactorRequired = true;
		} else if (result === 'success') {
			statusMessage = $_('layout.passwordResetSuccess');
			statusType = 'success';
			currentPassword = '';
			newPassword = '';
			confirmPassword = '';
			resetTwoFactorRequired = false;
		} else {
			statusMessage = $_(
				resetTwoFactorRequired ? 'twoFactor.invalidCode' : 'layout.passwordResetFailed'
			);
			statusType = 'error';
		}
	}

	// Same condition as LogoutButton.svelte.
	const accountLoggedIn = $derived(
		(!!$rawMasterKeyStore && (!!isOwnBackend()?.internalAuth || !!$materialiousBackendStore)) ||
			(!!$invidiousAuthStore && !isOwnBackend()?.internalAuth)
	);
	const canLogout = $derived((!isYTBackend() || isOwnBackend()?.internalAuth) && accountLoggedIn);
</script>

<div data-slot="settings-section" class="flex flex-col gap-6">
	<form onsubmit={onResetPassword}>
		<Field.Set>
			<Field.Legend>{$_('layout.resetPassword')}</Field.Legend>
			<Field.Group>
				<Field.Field>
					<Field.Label for="current-password">{$_('layout.currentPassword')}</Field.Label>
					<Input
						id="current-password"
						type="password"
						autocomplete="current-password"
						bind:value={currentPassword}
						required
					/>
				</Field.Field>
				<Field.Field>
					<Field.Label for="new-password">{$_('layout.newPassword')}</Field.Label>
					<Input
						id="new-password"
						type="password"
						autocomplete="new-password"
						bind:value={newPassword}
						required
					/>
					<PasswordMeter password={newPassword} />
				</Field.Field>
				<Field.Field>
					<Field.Label for="confirm-password">{$_('layout.confirmPassword')}</Field.Label>
					<Input
						id="confirm-password"
						type="password"
						autocomplete="new-password"
						bind:value={confirmPassword}
						required
					/>
				</Field.Field>
				{#if resetTwoFactorRequired}
					<Field.Field>
						<Field.Label for="reset-password-two-factor-code">{$_('twoFactor.code')}</Field.Label>
						<CodeInput
							id="reset-password-two-factor-code"
							bind:value={resetTwoFactorToken}
							disabled={isResetting}
						/>
					</Field.Field>
				{/if}
				{#if statusMessage}
					{#if statusType === 'error'}
						<Field.Error>{statusMessage}</Field.Error>
					{:else}
						<p class="flex items-center gap-2 text-sm" role="status">
							<CircleCheck class="size-4 shrink-0" />{statusMessage}
						</p>
					{/if}
				{/if}
				<div>
					<Button
						type="submit"
						disabled={isResetting ||
							(resetTwoFactorRequired && !/^[0-9]{6}$/.test(resetTwoFactorToken))}
					>
						{#if isResetting}<Spinner />{:else}<KeyRound />{/if}
						{$_('layout.changePassword')}
					</Button>
				</div>
			</Field.Group>
		</Field.Set>
	</form>
	<Separator />

	<Field.Set>
		<Field.Legend>{$_('layout.settings')}</Field.Legend>
		<Field.Group>
			<Field.Field orientation="horizontal">
				<Field.Label for="disable-settings-sync">{$_('layout.disableSettingsSync')}</Field.Label>
				<Switch id="disable-settings-sync" bind:checked={$disableSettingsSyncStore} />
			</Field.Field>
			<div
				class="flex flex-wrap gap-2 [&>button]:h-auto [&>button]:min-h-9 [&>button]:max-w-full [&>button]:py-1.5 [&>button]:whitespace-normal"
			>
				<Button variant="outline" onclick={() => transferSettings('export')}>
					<FileUp />{$_('layout.exportSettingsToAccount')}
				</Button>
				<Button variant="outline" onclick={() => transferSettings('import')}>
					<FileDown />{$_('layout.importSettingsFromAccount')}
				</Button>
			</div>
			{#if settingsTransferMessage}
				{#if settingsTransferError}
					<Field.Error>{settingsTransferMessage}</Field.Error>
				{:else}
					<p class="text-sm" role="status">{settingsTransferMessage}</p>
				{/if}
			{/if}
		</Field.Group>
	</Field.Set>

	{#if isOwnBackend()?.quickConnect}
		<Separator />
		<QuickConnectGroup />
	{/if}

	{#if isOwnBackend()?.twoFactorAuth && derivePassword}
		<Separator />
		{#key $materialiousBackendStore}
			<TwoFactorGroup {derivePassword} />
		{/key}
	{/if}

	<Separator />
	<ProfilesGroup />

	{#if canLogout && isOwnBackend()?.internalAuth}
		<Separator />
		<LogoutOthersGroup />
	{/if}

	<Separator />
	<div
		class="flex flex-wrap gap-2 [&>button]:h-auto [&>button]:min-h-9 [&>button]:max-w-full [&>button]:py-1.5 [&>button]:whitespace-normal"
	>
		{#if canLogout}
			<Button variant="outline" onclick={logout}><LogOut />{$_('layout.logout')}</Button>
		{/if}
		<Button variant="destructive" onclick={() => (showDeleteAccount = true)}>
			<TriangleAlert />{$_('layout.deleteAccount')}
		</Button>
	</div>
</div>

<Dialog.Root
	open={showDeleteAccount}
	onOpenChange={(open) => {
		if (!open && !isDeleting) cancelDeleteAccount();
	}}
>
	<Dialog.Content class="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-sm">
		<form class="flex flex-col gap-4" onsubmit={deleteAccount}>
			<Dialog.Header>
				<Dialog.Title>{$_('layout.deleteAccount')}</Dialog.Title>
				<Dialog.Description>{$_('layout.deleteAccountConfirm')}</Dialog.Description>
			</Dialog.Header>
			<Field.Field>
				<Field.Label for="delete-account-password">{$_('layout.currentPassword')}</Field.Label>
				<Input
					id="delete-account-password"
					type="password"
					autocomplete="current-password"
					bind:value={deletePassword}
					required
					disabled={isDeleting}
				/>
			</Field.Field>
			{#if deleteTwoFactorRequired}
				<Field.Field>
					<Field.Label for="delete-account-two-factor-code">{$_('twoFactor.code')}</Field.Label>
					<CodeInput
						id="delete-account-two-factor-code"
						bind:value={deleteTwoFactorToken}
						disabled={isDeleting}
					/>
				</Field.Field>
			{/if}
			{#if deleteFailed}
				<Field.Error>
					{$_(deleteTwoFactorRequired ? 'twoFactor.invalidCode' : 'layout.deleteAccountFailed')}
				</Field.Error>
			{/if}
			<Dialog.Footer>
				<Button type="button" variant="ghost" disabled={isDeleting} onclick={cancelDeleteAccount}>
					{$_('cancel')}
				</Button>
				<Button
					type="submit"
					variant="destructive"
					disabled={isDeleting ||
						!deletePassword ||
						!derivePassword ||
						(deleteTwoFactorRequired && !/^[0-9]{6}$/.test(deleteTwoFactorToken))}
				>
					{#if isDeleting}<Spinner />{:else}<TriangleAlert />{/if}
					{$_('layout.deleteAccount')}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
