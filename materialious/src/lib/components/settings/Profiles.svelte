<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { addAccount, signOut, switchProfile } from '#lib/auth';
	import { removeSavedProfile } from '#lib/profiles/remove';
	import { activeProfileIdStore, profilesStore } from '#lib/profiles/store';
	import { LEGACY_PROFILE_ID } from '#lib/profiles/credentialKeys';
	import type { Profile } from '#lib/profiles/registry';

	let confirmingRemoval = $state<string | null>(null);
	let busy = $state(false);

	// Until a profile is chosen explicitly the account in use is profile #1.
	const activeId = $derived($activeProfileIdStore ?? LEGACY_PROFILE_ID);

	// A profile added on this device is listed once the server has said which
	// account it is; that entry is the one in use. The account in use is always
	// listed, even before the server has named it.
	const rows = $derived(
		$profilesStore.some((profile) => profile.id === activeId)
			? $profilesStore
			: [
					...$profilesStore,
					{
						id: activeId,
						label: $_('layout.profiles.title'),
						kind: 'materialious'
					} as Profile
				]
	);

	// The label is the account's name; the row it stands for may be the
	// placeholder above, which has none of its own.
	function rowName(profile: Profile): string {
		return profile.label.trim() || profile.username?.trim() || $_('layout.profiles.title');
	}

	function initial(profile: Profile): string {
		return rowName(profile).charAt(0).toUpperCase() || '?';
	}

	function rowServer(profile: Profile): string {
		return (profile.kind === 'materialious' ? profile.backendUrl : profile.instance) ?? '';
	}

	let error = $state('');

	async function switchTo(profile: Profile) {
		if (busy || profile.id === activeId) return;
		busy = true;
		error = '';
		try {
			await switchProfile(profile.id);
		} catch {
			error = $_('layout.profiles.needsSignIn');
		} finally {
			busy = false;
		}
	}

	async function remove(profile: Profile) {
		if (busy) return;
		busy = true;
		confirmingRemoval = null;
		await removeSavedProfile(profile.id);
		busy = false;
	}

	async function add() {
		if (busy) return;
		busy = true;
		error = '';
		// Reloads onto the sign-in page, leaving the account in use as it is.
		addAccount();
	}
</script>

<h5 class="no-margin">{$_('layout.profiles.title')}</h5>

<nav class="wrap profiles">
	{#each rows as profile (profile.id)}
		<div class="profile surface-container-highest" class:active={profile.id === activeId}>
			<button
				class="identity"
				disabled={busy || profile.id === activeId}
				aria-label={$_('layout.profiles.switchTo', { label: rowName(profile) })}
				onclick={() => switchTo(profile)}
			>
				<span class="avatar" aria-hidden="true">{initial(profile)}</span>
				<span class="label">
					<strong>{rowName(profile)}</strong>
					<small>{rowServer(profile)}</small>
				</span>
				{#if profile.id === activeId}
					<i class="primary-text" aria-hidden="true">check_circle</i>
				{/if}
			</button>

			{#if confirmingRemoval === profile.id}
				<nav class="confirm">
					<span>{$_('layout.profiles.removeConfirm', { label: rowName(profile) })}</span>
					<span class="confirm-actions">
						<button class="tertiary" disabled={busy} onclick={() => remove(profile)}>
							<span>{$_('layout.profiles.remove', { label: rowName(profile) })}</span>
						</button>
						<button class="secondary" disabled={busy} onclick={() => (confirmingRemoval = null)}>
							<span>{$_('cancel')}</span>
						</button>
					</span>
				</nav>
			{:else}
				<button
					class="circle transparent"
					disabled={busy}
					aria-label={$_('layout.profiles.remove', { label: rowName(profile) })}
					onclick={() => (confirmingRemoval = profile.id)}
				>
					<i>delete</i>
				</button>
			{/if}
		</div>
	{/each}

	<button class="surface-container-highest add-account" disabled={busy} onclick={add}>
		<i>person_add</i>
		<span>{$_('layout.profiles.add')}</span>
	</button>

	{#if rows.length > 1}
		<button class="surface-container-highest add-account" disabled={busy} onclick={signOut}>
			<i>logout</i>
			<span>{$_('layout.profiles.signOut')}</span>
		</button>
	{/if}
</nav>

{#if error}
	<p class="error-text" role="alert">{error}</p>
{/if}

<style>
	.profiles {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.profile {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.25rem;
		border-radius: var(--border-radius);
	}

	.identity {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		flex: 1;
		min-width: 0;
		padding: 0.5rem;
		text-align: left;
		background: none;
	}

	.avatar {
		display: grid;
		place-items: center;
		flex: 0 0 2.5rem;
		width: 2.5rem;
		height: 2.5rem;
		border-radius: 50%;
		background-color: var(--primary-container);
		color: var(--on-primary-container);
		font-weight: 600;
	}

	.label {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.label strong,
	.label small {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.label small {
		color: var(--on-surface-variant);
	}

	.confirm {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		padding: 0.5rem;
	}

	.confirm > span {
		flex: 1 1 100%;
	}

	.confirm-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.add-account {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.75rem;
		border-radius: var(--border-radius);
		text-align: left;
	}
</style>
