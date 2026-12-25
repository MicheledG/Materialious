<script lang="ts">
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import { _ } from '#lib/i18n/index';
	import { addAccount, signOut, switchProfile } from '#lib/auth';
	import { removeSavedProfile } from '#lib/profiles/remove';
	import { activeProfileIdStore, profilesStore } from '#lib/profiles/store';
	import { LEGACY_PROFILE_ID } from '#lib/profiles/credentialKeys';
	import { chooseProfile } from '#lib/newui/book';
	import PinDialog from '#lib/newui/PinDialog.svelte';
	import {
		currentBook,
		markChosen,
		tryProfilePin,
		unlockedProfiles,
		waitSeconds
	} from '#lib/newui/state';
	import type { Profile } from '#lib/profiles/registry';
	import ProfileAvatar from '#lib/newui/ProfileAvatar.svelte';
	import * as AlertDialog from '#lib/newui/ui/alert-dialog/index.js';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';
	import * as Item from '#lib/newui/ui/item/index.js';

	// Same list and handlers as the old Profiles.svelte.
	let confirmingRemoval = $state<Profile | null>(null);
	let busy = $state(false);

	// Until a profile is chosen explicitly the account in use is profile #1.
	const activeId = $derived($activeProfileIdStore ?? LEGACY_PROFILE_ID);

	// The account in use is always listed, even before the server has named it.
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

	function rowName(profile: Profile): string {
		return profile.label.trim() || profile.username?.trim() || $_('layout.profiles.title');
	}

	function rowServer(profile: Profile): string {
		return (profile.kind === 'materialious' ? profile.backendUrl : profile.instance) ?? '';
	}

	let error = $state('');

	// The profile waiting for its PIN.
	let asking = $state<Profile | null>(null);

	async function checkPin(pin: string): Promise<string | null> {
		const target = asking;
		if (!target) return null;
		const result = await tryProfilePin(target.id, pin);
		if (result === 'wait') return $_('newUi.pinWait', { seconds: waitSeconds() });
		if (result === 'wrong') return $_('newUi.pinWrong');
		asking = null;
		await switchTo(target);
		return null;
	}

	async function switchTo(profile: Profile) {
		if (busy || profile.id === activeId) return;
		if (chooseProfile(currentBook(), profile.id, unlockedProfiles()).kind === 'pin') {
			asking = profile;
			return;
		}
		markChosen();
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

	async function remove() {
		const profile = confirmingRemoval;
		if (busy || !profile) return;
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

<Field.Set>
	<Field.Legend>{$_('layout.profiles.title')}</Field.Legend>
	<Item.Group class="flex flex-col gap-2">
		{#each rows as profile (profile.id)}
			<Item.Root variant="outline" size="sm" class="flex-nowrap">
				<button
					type="button"
					class="focus-visible:ring-ring/50 -m-1 flex min-w-0 flex-1 items-center gap-3 rounded-md p-1 text-left outline-none focus-visible:ring-3 disabled:cursor-default"
					disabled={busy || profile.id === activeId}
					aria-label={$_('layout.profiles.switchTo', { label: rowName(profile) })}
					onclick={() => switchTo(profile)}
				>
					<ProfileAvatar label={rowName(profile)} />
					<span class="flex min-w-0 flex-col">
						<span class="truncate font-medium">{rowName(profile)}</span>
						{#if rowServer(profile)}
							<span class="text-muted-foreground truncate text-xs">{rowServer(profile)}</span>
						{/if}
					</span>
					{#if profile.id === activeId}
						<CircleCheck class="ml-auto size-4 shrink-0" aria-hidden="true" />
					{/if}
				</button>
				<Button
					variant="ghost"
					size="icon-sm"
					disabled={busy}
					aria-label={$_('layout.profiles.remove', { label: rowName(profile) })}
					onclick={() => (confirmingRemoval = profile)}
				>
					<Trash2 />
				</Button>
			</Item.Root>
		{/each}
	</Item.Group>
	<div
		class="flex flex-wrap gap-2 [&>button]:h-auto [&>button]:min-h-9 [&>button]:max-w-full [&>button]:py-1.5 [&>button]:whitespace-normal"
	>
		<Button variant="outline" disabled={busy} onclick={add}>
			<UserPlus />{$_('layout.profiles.add')}
		</Button>
		{#if rows.length > 1}
			<Button variant="outline" disabled={busy} onclick={signOut}>
				<LogOut />{$_('layout.profiles.signOut')}
			</Button>
		{/if}
	</div>
	{#if error}<Field.Error>{error}</Field.Error>{/if}
</Field.Set>

<AlertDialog.Root
	open={!!confirmingRemoval}
	onOpenChange={(open) => {
		if (!open) confirmingRemoval = null;
	}}
>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>
				{$_('layout.profiles.removeConfirm', {
					label: confirmingRemoval ? rowName(confirmingRemoval) : ''
				})}
			</AlertDialog.Title>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{$_('cancel')}</AlertDialog.Cancel>
			<AlertDialog.Action variant="destructive" onclick={remove}>
				{$_('layout.profiles.remove', {
					label: confirmingRemoval ? rowName(confirmingRemoval) : ''
				})}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

{#if asking}
	<PinDialog
		title={$_('newUi.pinFor', { name: rowName(asking) })}
		onsubmit={checkPin}
		oncancel={() => (asking = null)}
	/>
{/if}
