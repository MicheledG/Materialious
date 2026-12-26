<script lang="ts">
	import Bell from '@lucide/svelte/icons/bell';
	import BellOff from '@lucide/svelte/icons/bell-off';
	import BellRing from '@lucide/svelte/icons/bell-ring';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Star from '@lucide/svelte/icons/star';
	import UserMinus from '@lucide/svelte/icons/user-minus';
	import { onDestroy, onMount } from 'svelte';
	import { amSubscribed, deleteUnsubscribe, postSubscribe } from '#lib/api/index';
	import { isYTBackend } from '#lib/backend';
	import { addToast } from '#lib/components/Toast.svelte';
	import { localDb } from '#lib/dexie';
	import { _ } from '#lib/i18n/index';
	import { invidiousAuthStore } from '#lib/store';
	import { priorityOf, type Priority } from '#lib/feed/engine/profile';
	import { prioritise } from '#lib/feed/feedActions';
	import { feedProfileStore } from '#lib/feed/profileStore';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as DropdownMenu from '#lib/newui/ui/dropdown-menu/index.js';
	import { loadSubscribedChannels } from './channels';

	let { authorId, bell = false }: { authorId: string; bell?: boolean } = $props();

	// The bell is the channel's weight in Home, as in the native app: All is More, Personalized is
	// Normal, None is Less.
	const BELL: { value: Priority; label: string }[] = [
		{ value: 'more', label: 'newUi.bell.all' },
		{ value: 'normal', label: 'newUi.bell.personalized' },
		{ value: 'less', label: 'newUi.bell.none' }
	];
	const level = $derived(
		$feedProfileStore ? priorityOf($feedProfileStore, authorId) : ('normal' as Priority)
	);

	// Undefined until the account has said.
	let subscribed = $state<boolean | undefined>();
	let favourited = $state(false);
	const favouriteItem = $derived(
		localDb.favouriteChannels.filter((item) => item.channelId === authorId)
	);

	let asking: ReturnType<typeof setTimeout> | undefined;
	let gone = false;
	function read(wait = 5000) {
		amSubscribed(authorId)
			.then((value) => (subscribed = value))
			.catch(() => {
				if (!gone) asking = setTimeout(() => read(Math.min(wait * 2, 60_000)), wait);
			});
	}
	onDestroy(() => {
		gone = true;
		clearTimeout(asking);
	});

	onMount(async () => {
		read();
		favourited = (await favouriteItem.count()) > 0;
	});

	function toggleSubscribed() {
		const next = !subscribed;
		subscribed = next;
		(next ? postSubscribe(authorId) : deleteUnsubscribe(authorId))
			.then(() => loadSubscribedChannels(true))
			.catch(() => {
				subscribed = !next;
				addToast({
					data: { text: $_(next ? 'subscribeFailed' : 'unsubscribeFailed'), icon: 'error' }
				});
			});
	}

	async function toggleFavourited() {
		if (favourited) {
			await favouriteItem.delete();
			favourited = false;
		} else {
			await localDb.favouriteChannels.add({ channelId: authorId, created: new Date() });
			favourited = true;
		}
	}
</script>

{#if $invidiousAuthStore || isYTBackend()}
	<div class="flex flex-wrap items-center gap-1">
		{#if !subscribed}
			<Button onclick={toggleSubscribed} disabled={subscribed === undefined}
				>{$_('subscribe')}</Button
			>
		{:else}
			<DropdownMenu.Root>
				<DropdownMenu.Trigger>
					{#snippet child({ props })}
						<Button {...props} variant="secondary">
							{#if bell}
								{#if level === 'more'}<BellRing />{:else if level === 'less'}<BellOff />{:else}<Bell
									/>{/if}
							{/if}
							{$_('tv.subscribed')}
							<ChevronDown />
						</Button>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="end" class="w-auto min-w-48">
					{#if bell}
						<DropdownMenu.RadioGroup
							value={level === 'never' ? 'less' : level}
							onValueChange={(value) => prioritise(authorId, value as Priority)}
						>
							{#each BELL as entry (entry.value)}
								<DropdownMenu.RadioItem value={entry.value}
									>{$_(entry.label)}</DropdownMenu.RadioItem
								>
							{/each}
						</DropdownMenu.RadioGroup>
						<DropdownMenu.Separator />
					{/if}
					<DropdownMenu.Item onclick={toggleSubscribed}>
						<UserMinus />
						{$_('unsubscribe')}
					</DropdownMenu.Item>
				</DropdownMenu.Content>
			</DropdownMenu.Root>
		{/if}
		{#if window.indexedDB && subscribed}
			<Button
				variant={favourited ? 'secondary' : 'outline'}
				size="icon"
				aria-label={favourited ? $_('unfavouriteChannel') : $_('favouriteChannel')}
				aria-pressed={favourited}
				onclick={toggleFavourited}
			>
				<Star class={favourited ? 'fill-current' : ''} />
			</Button>
		{/if}
	</div>
{:else}
	<Button variant="secondary" disabled>{$_('subscribe')}</Button>
{/if}
