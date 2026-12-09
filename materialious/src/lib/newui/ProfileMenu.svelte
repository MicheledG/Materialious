<script lang="ts">
	import ui from 'beercss';
	import { _ } from '#lib/i18n/index';
	import { addAccount, signOut, switchProfile } from '#lib/auth';
	import { activeProfileIdStore, profilesStore } from '#lib/profiles/store';
	import Avatar from './Avatar.svelte';
	import PinPad from './PinPad.svelte';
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

	interface Props {
		accountLoggedIn: boolean;
		onLogin: () => void;
		onclose: () => void;
	}

	let { accountLoggedIn, onLogin, onclose }: Props = $props();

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

	let pad = $state<{ mode: 'check' | 'set'; row: PickerRow } | null>(null);

	async function pick(row: PickerRow) {
		const unlocked = unlockedProfiles();
		const decision = chooseProfile(book, row.id, unlocked);
		if (decision.kind === 'stay' || decision.kind === 'unknown') {
			onclose();
			return;
		}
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
			onclose();
			return null;
		}
		const result = await tryProfilePin(target.row.id, pin);
		if (result === 'wait') return $_('newUi.pinWait', { seconds: waitSeconds() });
		if (result === 'wrong') return $_('newUi.pinWrong');
		pad = null;
		await pick(target.row);
		return null;
	}

	function openSettings() {
		onclose();
		ui('#dialog-settings');
	}

	function add() {
		markChosen();
		addAccount();
	}

	async function leave() {
		onclose();
		await signOut();
	}
</script>

<button type="button" class="nu-scrim" aria-label={$_('cancel')} onclick={onclose}></button>
<div class="nu-menu" role="menu">
	{#if pad}
		<PinPad
			title={pad.mode === 'set' ? $_('newUi.pinNew') : $_('newUi.pinFor', { name: pad.row.label })}
			note={pad.mode === 'set' ? $_('newUi.pinLocal') : undefined}
			onsubmit={submitPad}
			oncancel={() => (pad = null)}
		/>
	{:else}
		<span class="nu-grab" aria-hidden="true"></span>
		{#each rows as row (row.id)}
			<button
				type="button"
				role="menuitem"
				class="nu-row"
				class:on={row.active}
				onclick={() => pick(row)}
			>
				<Avatar label={row.label} size={40} />
				<span class="nu-rowt">
					<span>{row.label}</span>
					{#if row.username && row.active}<small>@{row.username}</small>{/if}
				</span>
				{#if row.locked}<i class="nu-rowi">lock</i>{/if}
				{#if row.active && !guestActive}<i class="nu-rowi nu-tick">check</i>{/if}
			</button>
		{/each}
		<button type="button" role="menuitem" class="nu-row" class:on={guestActive} onclick={guest}>
			<Avatar label={$_('newUi.guest')} size={40} guest />
			<span class="nu-rowt"><span>{$_('newUi.guest')}</span></span>
			{#if guestActive}<i class="nu-rowi nu-tick">check</i>{/if}
		</button>
		<hr />
		<button type="button" role="menuitem" class="nu-row" onclick={add}>
			<i class="nu-rowlead">add</i><span class="nu-rowt">{$_('newUi.addProfile')}</span>
		</button>
		{#if activeRow && !guestActive}
			<button
				type="button"
				role="menuitem"
				class="nu-row"
				onclick={() => (pad = { mode: 'set', row: activeRow })}
			>
				<i class="nu-rowlead">pin</i>
				<span class="nu-rowt">{hasPin ? $_('newUi.changePin') : $_('newUi.setPin')}</span>
			</button>
			{#if hasPin}
				<button
					type="button"
					role="menuitem"
					class="nu-row"
					onclick={() => {
						clearProfilePin(activeRow.id);
						onclose();
					}}
				>
					<i class="nu-rowlead">lock_open</i>
					<span class="nu-rowt">{$_('newUi.removePin')}</span>
				</button>
			{/if}
		{/if}
		<button type="button" role="menuitem" class="nu-row" onclick={openSettings}>
			<i class="nu-rowlead">settings</i><span class="nu-rowt">{$_('newUi.settings')}</span>
		</button>
		{#if accountLoggedIn && !guestActive}
			<button type="button" role="menuitem" class="nu-row" onclick={leave}>
				<i class="nu-rowlead">logout</i>
				<span class="nu-rowt">{$_('newUi.signOutName', { name: activeRow?.label ?? '' })}</span>
			</button>
		{:else if !accountLoggedIn}
			<button
				type="button"
				role="menuitem"
				class="nu-row"
				onclick={() => {
					onclose();
					onLogin();
				}}
			>
				<i class="nu-rowlead">login</i><span class="nu-rowt">{$_('newUi.signInNew')}</span>
			</button>
		{/if}
	{/if}
</div>
