<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { addAccount, switchProfile } from '#lib/auth';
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
	import { markChosen, pinsStore, tryProfilePin, unlockedProfiles, waitSeconds } from './state';

	let { onclose }: { onclose: () => void } = $props();

	const book = $derived<Book>({
		profiles: $profilesStore,
		activeId: $activeProfileIdStore,
		pins: $pinsStore
	});
	const rows = $derived(pickerRows(book, $_('newUi.account')));
	const guestActive = $derived(currentId(book) === GUEST_PROFILE_ID);

	let asking = $state<PickerRow | null>(null);

	async function pick(id: string, label: string) {
		const unlocked = unlockedProfiles();
		const decision = chooseProfile(book, id, unlocked);
		if (decision.kind === 'unknown') return;

		if (book.pins[id] && !unlocked.has(id)) {
			asking = rows.find((row) => row.id === id) ?? { id, label, locked: true, active: false };
			return;
		}

		markChosen();
		if (decision.kind === 'stay') {
			onclose();
			return;
		}
		await switchProfile(id);
	}

	async function checkPin(pin: string): Promise<string | null> {
		if (!asking) return null;
		const target = asking;
		const result = await tryProfilePin(target.id, pin);
		if (result === 'wait') return $_('newUi.pinWait', { seconds: waitSeconds() });
		if (result === 'wrong') return $_('newUi.pinWrong');
		asking = null;
		await pick(target.id, target.label);
		return null;
	}

	function addProfile() {
		markChosen();
		addAccount();
	}
</script>

<div class="nu-picker" role="dialog" aria-label={$_('newUi.profiles')}>
	{#if asking}
		<PinPad
			title={$_('newUi.pinFor', { name: asking.label })}
			onsubmit={checkPin}
			oncancel={() => (asking = null)}
		/>
	{:else}
		<div class="nu-tiles">
			{#each rows as row (row.id)}
				<button type="button" class="nu-tile" onclick={() => pick(row.id, row.label)}>
					<span class="nu-tilea" class:ring={row.active}>
						<Avatar label={row.label} size={112} />
						{#if row.locked}<i class="nu-lock">lock</i>{/if}
					</span>
					<span class="nu-tilen">{row.label}</span>
				</button>
			{/each}
			<button
				type="button"
				class="nu-tile"
				onclick={() => pick(GUEST_PROFILE_ID, $_('newUi.guest'))}
			>
				<span class="nu-tilea" class:ring={guestActive}>
					<Avatar label={$_('newUi.guest')} size={112} guest />
				</span>
				<span class="nu-tilen">{$_('newUi.guest')}</span>
			</button>
			<button type="button" class="nu-tile" onclick={addProfile}>
				<span class="nu-tilea nu-add"><i>add</i></span>
				<span class="nu-tilen">{$_('newUi.add')}</span>
			</button>
		</div>
	{/if}
</div>
