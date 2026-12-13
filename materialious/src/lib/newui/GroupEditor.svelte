<script lang="ts">
	import { get } from 'svelte/store';
	import { activeGroups } from '#lib/feed/engine/profile';
	import { newGroupId, removeGroup, saveGroup } from '#lib/feed/feedActions';
	import { feedProfileStore } from '#lib/feed/profileStore';
	import { _ } from '#lib/i18n/index';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { Checkbox } from '#lib/newui/ui/checkbox/index.js';
	import * as Dialog from '#lib/newui/ui/dialog/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import { subscribedChannels } from './channels';
	import { filterChannels, sortByName } from './subscriptionChannels';

	let {
		open = $bindable(false),
		groupId,
		onsaved
	}: { open?: boolean; groupId?: string; onsaved?: (id: string) => void } = $props();

	let name = $state('');
	let query = $state('');
	let picked = $state<string[]>([]);

	// Opening the editor loads the group, or starts an empty one.
	$effect(() => {
		if (!open) return;
		const group = groupId
			? activeGroups(get(feedProfileStore)).find((g) => g.id === groupId)
			: undefined;
		name = group?.name ?? '';
		picked = group ? [...group.channelIds] : [];
		query = '';
	});

	const channels = $derived(filterChannels(sortByName($subscribedChannels), query));

	function toggle(id: string) {
		picked = picked.includes(id) ? picked.filter((entry) => entry !== id) : [...picked, id];
	}

	function save(event: Event) {
		event.preventDefault();
		const trimmed = name.trim();
		if (!trimmed || picked.length === 0) return;
		const id = groupId ?? newGroupId();
		saveGroup(id, { name: trimmed, channelIds: picked });
		open = false;
		onsaved?.(id);
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>{groupId ? $_('newUi.home.editGroup') : $_('newUi.home.newGroup')}</Dialog.Title
			>
		</Dialog.Header>
		<form class="flex flex-col gap-3" onsubmit={save}>
			<Input
				aria-label={$_('newUi.home.groupName')}
				placeholder={$_('newUi.home.groupName')}
				bind:value={name}
			/>
			<Input
				type="search"
				aria-label={$_('newUi.subs.searchChannels')}
				placeholder={$_('newUi.subs.searchChannels')}
				bind:value={query}
			/>
			<ul class="flex max-h-64 flex-col overflow-y-auto">
				{#each channels as channel (channel.authorId)}
					<li>
						<label class="flex min-h-11 items-center gap-3">
							<Checkbox
								checked={picked.includes(channel.authorId)}
								onCheckedChange={() => toggle(channel.authorId)}
							/>
							<span class="truncate text-sm">{channel.author}</span>
						</label>
					</li>
				{/each}
			</ul>
			<Dialog.Footer>
				{#if groupId}
					<Button
						type="button"
						variant="outline"
						onclick={() => {
							removeGroup(groupId);
							open = false;
							onsaved?.('all');
						}}>{$_('delete')}</Button
					>
				{/if}
				<Button type="submit" disabled={!name.trim() || picked.length === 0}>
					{$_('newUi.settingsPage.save')}
				</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
