<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Bell from '@lucide/svelte/icons/bell';
	import Check from '@lucide/svelte/icons/check';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import LockIcon from '@lucide/svelte/icons/lock';
	import LockOpen from '@lucide/svelte/icons/lock-open';
	import LogIn from '@lucide/svelte/icons/log-in';
	import ListMusic from '@lucide/svelte/icons/list-music';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Plus from '@lucide/svelte/icons/plus';
	import Download from '@lucide/svelte/icons/download';
	import Keyboard from '@lucide/svelte/icons/keyboard';
	import Settings from '@lucide/svelte/icons/settings';
	import Tv from '@lucide/svelte/icons/tv';
	import Users from '@lucide/svelte/icons/users';
	import { _ } from '#lib/i18n/index';
	import { resolvePath } from '#lib/paths';
	import { addAccount, signOut, switchProfile } from '#lib/auth';
	import { activeProfileIdStore, profilesStore } from '#lib/profiles/store';
	import { Badge } from '#lib/newui/ui/badge/index.js';
	import * as DropdownMenu from '#lib/newui/ui/dropdown-menu/index.js';
	import PinDialog from './PinDialog.svelte';
	import ProfileAvatar from './ProfileAvatar.svelte';
	import {
		chooseProfile,
		currentId,
		GUEST_PROFILE_ID,
		pickerRows,
		type Book,
		type PickerRow
	} from './book';
	import {
		clearProfilePin,
		markChosen,
		pinsStore,
		setProfilePin,
		tryProfilePin,
		unlockedProfiles,
		waitSeconds
	} from './state';
	import { canInstall, installApp } from './install';
	import { shortcutsOpen } from './shortcutsState';
	import { countLabel, type ShellTools } from './tools';
	import type { Snippet } from 'svelte';

	interface Props {
		accountLoggedIn: boolean;
		onLogin: () => void;
		/** Offered here on a phone, where the header has no room for them. */
		tools?: ShellTools;
		/** Pages the phone's bottom bar has no room for. */
		links?: { id: string; href: string; label: string; icon: typeof Settings }[];
		/** The avatar button that opens the menu. */
		trigger: Snippet<[{ props: Record<string, unknown> }]>;
	}

	let { accountLoggedIn, onLogin, tools, links, trigger }: Props = $props();

	const book = $derived<Book>({
		profiles: $profilesStore,
		activeId: $activeProfileIdStore,
		pins: $pinsStore
	});
	const rows = $derived(pickerRows(book, $_('newUi.account')));
	const activeId = $derived(currentId(book));
	const guestActive = $derived(activeId === GUEST_PROFILE_ID);
	const activeRow = $derived(rows.find((row) => row.active));
	const hasPin = $derived(!!$pinsStore[activeId]);

	let open = $state(false);
	let pad = $state<{ mode: 'check' | 'set'; row: PickerRow } | null>(null);

	async function pick(row: PickerRow) {
		const decision = chooseProfile(book, row.id, unlockedProfiles());
		if (decision.kind === 'stay' || decision.kind === 'unknown') return;
		if (decision.kind === 'pin') {
			pad = { mode: 'check', row };
			return;
		}
		markChosen();
		await switchProfile(row.id);
	}

	async function guest() {
		markChosen();
		await switchProfile(GUEST_PROFILE_ID);
	}

	async function submitPad(pin: string): Promise<string | null> {
		if (!pad) return null;
		const target = pad;
		if (target.mode === 'set') {
			await setProfilePin(target.row.id, pin);
			pad = null;
			return null;
		}
		const result = await tryProfilePin(target.row.id, pin);
		if (result === 'wait') return $_('newUi.pinWait', { seconds: waitSeconds() });
		if (result === 'wrong') return $_('newUi.pinWrong');
		pad = null;
		await pick(target.row);
		return null;
	}
</script>

<DropdownMenu.Root bind:open>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}
			{@render trigger({ props })}
		{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Content align="end" class="w-64">
		<DropdownMenu.Group>
			{#each rows as row (row.id)}
				<DropdownMenu.Item onSelect={() => pick(row)}>
					<ProfileAvatar label={row.label} size="sm" />
					<span class="truncate">{row.label}</span>
					{#if row.locked}<LockIcon class="text-muted-foreground ms-auto" />{/if}
					{#if row.active && !guestActive}<Check class="ms-auto" />{/if}
				</DropdownMenu.Item>
			{/each}
			<DropdownMenu.Item onSelect={guest}>
				<ProfileAvatar label={$_('newUi.guest')} size="sm" guest />
				<span class="truncate">{$_('newUi.guest')}</span>
				{#if guestActive}<Check class="ms-auto" />{/if}
			</DropdownMenu.Item>
		</DropdownMenu.Group>
		<DropdownMenu.Separator />
		<DropdownMenu.Group>
			<DropdownMenu.Item
				onSelect={() => {
					markChosen();
					addAccount();
				}}
			>
				<Plus />{$_('newUi.addProfile')}
			</DropdownMenu.Item>
			{#if activeRow && !guestActive}
				<DropdownMenu.Item onSelect={() => (pad = { mode: 'set', row: activeRow })}>
					<KeyRound />{hasPin ? $_('newUi.changePin') : $_('newUi.setPin')}
				</DropdownMenu.Item>
				{#if hasPin}
					<DropdownMenu.Item onSelect={() => clearProfilePin(activeRow.id)}>
						<LockOpen />{$_('newUi.removePin')}
					</DropdownMenu.Item>
				{/if}
			{/if}
		</DropdownMenu.Group>
		<DropdownMenu.Separator />
		{#if links?.length}
			<DropdownMenu.Group>
				{#each links as link (link.id)}
					<DropdownMenu.Item onSelect={() => goto(resolvePath(link.href))}>
						<link.icon />{link.label}
					</DropdownMenu.Item>
				{/each}
			</DropdownMenu.Group>
			<DropdownMenu.Separator />
		{/if}
		{#if tools}
			<DropdownMenu.Group>
				<DropdownMenu.Item onSelect={tools.onQueue}>
					<ListMusic />{$_('queue.header')}
					{#if tools.queueCount}
						<Badge class="ms-auto">{countLabel(tools.queueCount)}</Badge>
					{/if}
				</DropdownMenu.Item>
				{#if tools.remote}
					<DropdownMenu.Item onSelect={tools.remote.onOpen}>
						<Tv />{$_('remote.header')}
					</DropdownMenu.Item>
				{/if}
				{#if tools.watchParty}
					<DropdownMenu.Item onSelect={tools.watchParty.onOpen}>
						<Users />{$_('watchParty.header')}
					</DropdownMenu.Item>
				{/if}
				{#if tools.notifications}
					<DropdownMenu.Item onSelect={tools.notifications.onOpen}>
						<Bell />{$_('layout.notifications')}
						{#if tools.notifications.count}
							<Badge class="ms-auto">{countLabel(tools.notifications.count)}</Badge>
						{/if}
					</DropdownMenu.Item>
				{/if}
			</DropdownMenu.Group>
			<DropdownMenu.Separator />
		{/if}
		<DropdownMenu.Group>
			<DropdownMenu.Item onSelect={() => goto(resolve('/(app)/settings'))}>
				<Settings />{$_('newUi.settings')}
			</DropdownMenu.Item>
			{#if $canInstall}
				<DropdownMenu.Item onSelect={() => void installApp()}>
					<Download />{$_('newUi.installApp')}
				</DropdownMenu.Item>
			{/if}
			<DropdownMenu.Item class="max-md:hidden" onSelect={() => shortcutsOpen.set(true)}>
				<Keyboard />{$_('newUi.shortcuts.title')}
			</DropdownMenu.Item>
			{#if accountLoggedIn && !guestActive}
				<DropdownMenu.Item onSelect={() => signOut()}>
					<LogOut />{$_('newUi.signOutName', { name: activeRow?.label ?? '' })}
				</DropdownMenu.Item>
			{:else if !accountLoggedIn}
				<DropdownMenu.Item onSelect={onLogin}>
					<LogIn />{$_('newUi.signInNew')}
				</DropdownMenu.Item>
			{/if}
		</DropdownMenu.Group>
	</DropdownMenu.Content>
</DropdownMenu.Root>

{#if pad}
	<PinDialog
		title={pad.mode === 'set' ? $_('newUi.pinNew') : $_('newUi.pinFor', { name: pad.row.label })}
		note={pad.mode === 'set' ? $_('newUi.pinLocal') : undefined}
		onsubmit={submitPad}
		oncancel={() => (pad = null)}
	/>
{/if}
