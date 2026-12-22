<script lang="ts">
	import type { Component } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Download from '@lucide/svelte/icons/download';
	import FileDown from '@lucide/svelte/icons/file-down';
	import Filter from '@lucide/svelte/icons/filter';
	import House from '@lucide/svelte/icons/house';
	import Info from '@lucide/svelte/icons/info';
	import Keyboard from '@lucide/svelte/icons/keyboard';
	import LayoutGrid from '@lucide/svelte/icons/layout-grid';
	import Palette from '@lucide/svelte/icons/palette';
	import PlayCircle from '@lucide/svelte/icons/circle-play';
	import Rocket from '@lucide/svelte/icons/rocket';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import ThumbsDown from '@lucide/svelte/icons/thumbs-down';
	import User from '@lucide/svelte/icons/user';
	import Ban from '@lucide/svelte/icons/ban';
	import ChevronsDown from '@lucide/svelte/icons/chevrons-down';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { _ } from '#lib/i18n/index';
	import { materialiousBackendStore, rawMasterKeyStore } from '#lib/store';
	import {
		getSettingsTabs,
		getTabLabel,
		updateAccountTabs,
		type SettingsTab,
		type SettingsTabCategories
	} from '#lib/components/settings/tabs';
	import Lazy from '#lib/newui/Lazy.svelte';
	import { sectionViews } from '#lib/newui/settings/sections';
	import * as Item from '#lib/newui/ui/item/index.js';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Tabs from '#lib/newui/ui/tabs/index.js';

	const icons: Record<SettingsTabCategories, Component<any>> = {
		interface: LayoutGrid,
		theme: Palette,
		player: PlayCircle,
		filters: Filter,
		homeFeed: House,
		ryd: ThumbsDown,
		sponsorblock: Ban,
		dearrow: ChevronsDown,
		about: Info,
		update: Download,
		engine: Rocket,
		binds: Keyboard,
		export: FileDown,
		account: User,
		admin: ShieldCheck,
		profiles: User
	};

	let tabs: SettingsTab[] = $state(updateAccountTabs(getSettingsTabs()));
	rawMasterKeyStore.subscribe(() => (tabs = updateAccountTabs(tabs)));
	materialiousBackendStore.subscribe(() => (tabs = updateAccountTabs(tabs)));

	// Below `md` (48rem) the sections are a list and one opens at a time.
	const compact = new MediaQuery('max-width: 47.99rem');
	const requested = $derived(page.url.searchParams.get('section'));
	const current = $derived(tabs.find((tab) => tab.id === requested));
	// Desktop always shows a section; phone shows the list until one is chosen.
	const selected = $derived(current ?? (compact.current ? undefined : tabs[0]));

	// A section mounts the first time it opens, so its own requests (2FA status,
	// admin users) are not made until it is shown.
	let visited = $state<string[]>([]);
	$effect(() => {
		if (selected && !visited.includes(selected.id)) visited = [...visited, selected.id];
	});

	function open(id: string) {
		void goto(`?section=${id}`, {
			reset: false,
			replace: !compact.current
		});
	}
</script>

<div data-slot="settings" class="text-foreground mx-auto flex w-full max-w-5xl flex-col gap-4 p-4">
	{#if compact.current && !selected}
		<h1 class="text-xl font-semibold">{$_('layout.settings')}</h1>
		<Item.Group role="group" aria-label={$_('layout.settings')}>
			{#each tabs as tab (tab.id)}
				{@const Icon = icons[tab.id]}
				<Item.Root variant="outline" size="sm" class="mb-2 min-h-11">
					{#snippet child({ props })}
						<a
							{...props}
							href={`?section=${tab.id}`}
							onclick={(event) => {
								event.preventDefault();
								open(tab.id);
							}}
						>
							<Item.Media variant="icon"><Icon /></Item.Media>
							<Item.Content><Item.Title>{getTabLabel(tab, $_)}</Item.Title></Item.Content>
							<Item.Actions><ChevronRight class="size-4" /></Item.Actions>
						</a>
					{/snippet}
				</Item.Root>
			{/each}
		</Item.Group>
	{:else if compact.current && selected}
		<div class="flex items-center gap-2">
			<Button
				variant="ghost"
				size="icon"
				aria-label={$_('layout.settings')}
				onclick={() => void goto('?', { reset: true })}
			>
				<ArrowLeft />
			</Button>
			<h1 class="min-w-0 text-xl font-semibold break-words">{getTabLabel(selected, $_)}</h1>
		</div>
		{#each tabs as tab (tab.id)}
			<div hidden={tab.id !== selected.id}>
				{#if visited.includes(tab.id)}<Lazy load={sectionViews[tab.id]} />{/if}
			</div>
		{/each}
	{:else if selected}
		<h1 class="text-xl font-semibold">{$_('layout.settings')}</h1>
		<Tabs.Root value={selected.id} onValueChange={open} orientation="vertical" class="gap-8">
			<Tabs.List variant="line" class="w-56 shrink-0 items-stretch">
				{#each tabs as tab (tab.id)}
					{@const Icon = icons[tab.id]}
					<Tabs.Trigger value={tab.id} class="justify-start">
						<Icon />{getTabLabel(tab, $_)}
					</Tabs.Trigger>
				{/each}
			</Tabs.List>
			<div class="min-w-0 flex-1">
				{#each tabs as tab (tab.id)}
					<Tabs.Content value={tab.id}>
						{#if visited.includes(tab.id)}<Lazy load={sectionViews[tab.id]} />{/if}
					</Tabs.Content>
				{/each}
			</div>
		</Tabs.Root>
	{/if}
</div>
