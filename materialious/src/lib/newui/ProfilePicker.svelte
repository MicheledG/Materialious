<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import LockIcon from '@lucide/svelte/icons/lock';
	import { _ } from '#lib/i18n/index';
	import { addAccount, switchProfile } from '#lib/auth';
	import { activeProfileIdStore, profilesStore } from '#lib/profiles/store';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Avatar from '#lib/newui/ui/avatar/index.js';
	import * as Dialog from '#lib/newui/ui/dialog/index.js';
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

{#if asking}
	<PinDialog
		title={$_('newUi.pinFor', { name: asking.label })}
		onsubmit={checkPin}
		oncancel={() => (asking = null)}
	/>
{:else}
	<Dialog.Root open onOpenChange={(open) => !open && pick(currentId(book), '')}>
		<Dialog.Content
			class="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl"
			showCloseButton={false}
		>
			<Dialog.Header>
				<Dialog.Title>{$_('newUi.profiles')}</Dialog.Title>
			</Dialog.Header>
			<div class="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-2">
				{#each rows as row (row.id)}
					<Button
						variant={row.active && !guestActive ? 'secondary' : 'ghost'}
						class="h-auto flex-col gap-2 py-4"
						onclick={() => pick(row.id, row.label)}
					>
						<ProfileAvatar label={row.label} class="size-16" />
						<span class="flex max-w-full items-center gap-1">
							<span class="truncate">{row.label}</span>
							{#if row.locked}<LockIcon />{/if}
						</span>
					</Button>
				{/each}
				<Button
					variant={guestActive ? 'secondary' : 'ghost'}
					class="h-auto flex-col gap-2 py-4"
					onclick={() => pick(GUEST_PROFILE_ID, $_('newUi.guest'))}
				>
					<ProfileAvatar label={$_('newUi.guest')} class="size-16" guest />
					<span class="truncate">{$_('newUi.guest')}</span>
				</Button>
				<Button variant="ghost" class="h-auto flex-col gap-2 py-4" onclick={addProfile}>
					<Avatar.Root class="size-16">
						<Avatar.Fallback><Plus class="size-6" /></Avatar.Fallback>
					</Avatar.Root>
					<span>{$_('newUi.add')}</span>
				</Button>
			</div>
		</Dialog.Content>
	</Dialog.Root>
{/if}
