<script lang="ts">
	import { onMount as onMountBack, tick } from 'svelte';
	import { flushGone, registerBack } from './nav';
	import { _ } from '#lib/i18n/index';
	import { addAccount, switchProfile } from '#lib/auth';
	import { activeProfileIdStore, profilesStore } from '#lib/profiles/store';
	import {
		chooseProfile,
		currentId,
		GUEST_PROFILE_ID,
		pickerRows,
		type Book,
		type PickerRow
	} from '#lib/newui/book';
	import {
		markChosen,
		pinsStore,
		tryProfilePin,
		unlockedProfiles,
		waitSeconds
	} from '#lib/newui/state';
	import Avatar from './Avatar.svelte';
	import Icon from './Icon.svelte';
	import Keypad from './Keypad.svelte';
	import MarkLogo from './MarkLogo.svelte';

	// The profile picker: the full screen at launch, and the panel the rail opens.
	let {
		mode,
		onclose,
		onpicked
	}: {
		mode: 'screen' | 'panel';
		/** Back, or the same profile chosen again. */
		onclose: () => void;
		/** A profile was chosen and no reload is needed. */
		onpicked: () => void;
	} = $props();

	const book = $derived<Book>({
		profiles: $profilesStore,
		activeId: $activeProfileIdStore,
		pins: $pinsStore
	});
	const rows = $derived(pickerRows(book, $_('newUi.account')));
	const active = $derived(currentId(book));

	let asking = $state<PickerRow | null>(null);
	let pinError = $state('');

	function begin(id: string, label: string) {
		const unlocked = unlockedProfiles();
		const decision = chooseProfile(book, id, unlocked);
		if (decision.kind === 'unknown') return;
		if (decision.kind === 'pin') {
			pinError = '';
			asking = rows.find((row) => row.id === id) ?? { id, label, locked: true, active: false };
			return;
		}
		void finish(id, decision.kind);
	}

	/** Leaving the keypad puts focus back on the profile that asked for it. */
	function closeKeypad() {
		const id = asking?.id;
		asking = null;
		void tick().then(() =>
			document.querySelector<HTMLElement>(`[data-profile="${id}"]`)?.focus({ preventScroll: true })
		);
	}

	async function finish(id: string, kind: 'stay' | 'switch') {
		markChosen();
		if (kind === 'stay') {
			onpicked();
			return;
		}
		// The switch reloads the page; the picker is not shown again for it.
		flushGone();
		await switchProfile(id);
	}

	async function checkPin(pin: string): Promise<void> {
		if (!asking) return;
		const target = asking;
		const result = await tryProfilePin(target.id, pin);
		if (result === 'wait') {
			pinError = $_('newUi.pinWait', { seconds: waitSeconds() });
			return;
		}
		if (result === 'wrong') {
			pinError = $_('newUi.pinWrong');
			return;
		}
		asking = null;
		begin(target.id, target.label);
	}

	function add() {
		markChosen();
		flushGone();
		addAccount();
	}

	function back(): boolean {
		if (asking) {
			closeKeypad();
			return true;
		}
		return false;
	}

	onMountBack(() => registerBack(back));
</script>

{#if asking}
	<div class="tv-center-stage">
		<Keypad
			title={$_('newUi.pinFor', { name: asking.label })}
			error={pinError}
			onsubmit={checkPin}
			oncancel={closeKeypad}
		/>
	</div>
{:else if mode === 'screen'}
	<div class="tv-picker">
		<div class="tv-picker-logo"><MarkLogo size={72} /></div>
		<div class="tv-picker-row" data-tv-scope>
			{#each rows as row (row.id)}
				<button
					class="tv-profile"
					class:tv-profile-active={row.active}
					data-profile={row.id}
					onclick={() => begin(row.id, row.label)}
				>
					<Avatar label={row.label} size={220} lock={row.locked} />
					<span class="tv-profile-name">{row.label}</span>
				</button>
			{/each}
			<button
				class="tv-profile"
				data-profile={GUEST_PROFILE_ID}
				onclick={() => begin(GUEST_PROFILE_ID, $_('newUi.guest'))}
			>
				<Avatar label={$_('newUi.guest')} size={220} guest />
				<span class="tv-profile-name">{$_('newUi.guest')}</span>
			</button>
			<button class="tv-profile" onclick={add}>
				<Avatar label={$_('newUi.add')} size={220} add />
				<span class="tv-profile-name">{$_('newUi.add')}</span>
			</button>
		</div>
	</div>
{:else}
	<div class="tv-panel" data-tv-modal>
		{#each rows as row (row.id)}
			<button class="tv-panel-row" data-profile={row.id} onclick={() => begin(row.id, row.label)}>
				<Avatar label={row.label} size={72} />
				<span class="tv-panel-label">{row.label}</span>
				{#if row.id === active}<span class="tv-panel-end"><Icon name="check" size={40} /></span>
				{:else if row.locked}<span class="tv-panel-end"><Icon name="lock" size={36} /></span>{/if}
			</button>
		{/each}
		<button
			class="tv-panel-row"
			data-profile={GUEST_PROFILE_ID}
			onclick={() => begin(GUEST_PROFILE_ID, $_('newUi.guest'))}
		>
			<Avatar label={$_('newUi.guest')} size={72} guest />
			<span class="tv-panel-label">{$_('newUi.guest')}</span>
			{#if active === GUEST_PROFILE_ID}<span class="tv-panel-end"
					><Icon name="check" size={40} /></span
				>{/if}
		</button>
		<button class="tv-panel-row" onclick={add}>
			<Avatar label={$_('newUi.add')} size={72} add />
			<span class="tv-panel-label">{$_('newUi.addProfile')}</span>
		</button>
		<button class="tv-panel-row" onclick={onclose}>
			<Avatar label="" size={72} all />
			<span class="tv-panel-label">{$_('tv.allProfiles')}</span>
		</button>
	</div>
{/if}
