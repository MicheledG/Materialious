<script lang="ts">
	import { resolve } from '$app/paths';
	import { fromStore } from 'svelte/store';
	import { Capacitor } from '@capacitor/core';
	import { iso31661 } from 'iso-3166';
	import Check from '@lucide/svelte/icons/check';
	import Copy from '@lucide/svelte/icons/copy';
	import Link from '@lucide/svelte/icons/link';
	import Link2Off from '@lucide/svelte/icons/link-2-off';
	import LogOut from '@lucide/svelte/icons/log-out';
	import X from '@lucide/svelte/icons/x';
	import { bookmarkletSaveToUrl } from '#lib/externalSettings/index';
	import { titleCases, type TitleCase } from '#lib/letterCasing';
	import { isContentRegion } from '#lib/regions';
	import { _, locale } from '#lib/i18n/index';
	import { regionName } from '#lib/languageNames';
	import { isUnrestrictedPlatform, isYTBackend, remoteMaterialiousSupported } from '#lib/backend';
	import { timeout } from '#lib/utils';
	import { shareURL } from '#lib/download';
	import { getPages } from '#lib/navPages';
	import {
		setInvidiousInstance,
		invidiousLogout,
		logout,
		setMaterialiousBackend,
		removeMaterialiousBackend
	} from '#lib/auth';
	import {
		invidiousAuthStore,
		backendInUseStore,
		materialiousBackendStore,
		invidiousInstanceStore,
		rawMasterKeyStore,
		interfaceAndroidUseNativeShare,
		interfaceAutoExpandChapters,
		interfaceAutoExpandComments,
		interfaceAutoExpandDesc,
		interfaceHideShorts,
		interfaceDefaultPage,
		interfaceCustomTitleBar,
		interfaceForceCase,
		interfaceRegionStore,
		interfaceSearchHistoryEnabled,
		interfaceSearchSuggestionsStore,
		searchHistoryStore,
		watchHistoryEnabledStore,
		interfacePreserveTranslation,
		interfaceMobileBackButtonStore
	} from '#lib/store';
	import { interfaceAllowInsecureRequests } from '#lib/stores';
	import { isOwnBackend } from '#lib/shared/index';
	import { isTizenTv } from '#lib/platform';
	import { newInterfaceStore } from '#lib/newui/state';
	import { isMobile } from '#lib/utils';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import { Switch } from '#lib/newui/ui/switch/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';
	import * as Select from '#lib/newui/ui/select/index.js';

	let invidiousInstance = $derived($invidiousInstanceStore ?? '');
	let invalidInstance = $state(false);

	let materialiousBackend = $derived($materialiousBackendStore ?? '');
	let invalidMaterialiousBackend = $state(false);

	const accountLoggedIn = $derived(
		(!!$rawMasterKeyStore && (!!isOwnBackend()?.internalAuth || !!$materialiousBackendStore)) ||
			(!!$invidiousAuthStore && !isOwnBackend()?.internalAuth)
	);
	const canLogout = $derived((!isYTBackend() || isOwnBackend()?.internalAuth) && accountLoggedIn);

	async function setMaterialiousInstance(event: Event) {
		event.preventDefault();
		if (!remoteMaterialiousSupported()) return;
		invalidMaterialiousBackend = !(await setMaterialiousBackend(materialiousBackend));

		if (invalidMaterialiousBackend) return;

		await timeout(100);
		location.reload();
	}

	async function removeMaterialiousInstance() {
		if (!remoteMaterialiousSupported()) return;
		await removeMaterialiousBackend();

		await timeout(100);
		location.reload();
	}

	async function setInstance(event: Event) {
		event.preventDefault();
		invalidInstance = !(await setInvidiousInstance(invidiousInstance));

		if (invalidInstance) return;

		await timeout(100);
		location.reload();
	}

	async function setBackend(backend: string) {
		backendInUseStore.set(backend as 'ivg' | 'yt');
		await timeout(100);
		location.reload();
	}

	function setCustomTitleBar(enabled: boolean) {
		interfaceCustomTitleBar.set(enabled);
		// The window is recreated so the OS frame can change.
		void window.electronAPI?.setCustomTitleBar(enabled).catch(() => {});
	}

	function setNewInterface(enabled: boolean) {
		newInterfaceStore.set(enabled);
		// Turning it off reloads, so the new interface's stylesheet leaves the page.
		if (!enabled) setTimeout(() => location.reload(), 300);
	}

	function setSearchHistory(enabled: boolean) {
		interfaceSearchHistoryEnabled.set(enabled);
		searchHistoryStore.set([]);
	}

	const pages = $derived.by(() => {
		// Pages depend on whether an Invidious account is linked.
		void $invidiousAuthStore;
		return getPages();
	});
	const currentPage = $derived(
		pages.some((page) => page.href === $interfaceDefaultPage)
			? $interfaceDefaultPage
			: pages[0]?.href
	);

	const backends = [
		{ label: 'Invidious', value: 'ivg' },
		{ label: $_('newUi.youtubeExperimental'), value: 'yt' }
	];
	const regions = $derived(
		iso31661
			.filter((region) => isContentRegion(region.alpha2))
			.map((region) => ({
				label: regionName(region.alpha2, $locale, region.name),
				value: region.alpha2 as string
			}))
			.sort((a, b) => a.label.localeCompare(b.label, $locale))
	);
	const cases = $derived(
		titleCases.map((caseType) => ({
			label: $_(`letterCases.${caseType}`),
			value: caseType as string
		}))
	);

	const toggles = [
		{
			id: 'search-history',
			label: 'layout.searchHistory',
			state: fromStore(interfaceSearchHistoryEnabled),
			change: setSearchHistory
		},
		{
			id: 'watch-history',
			label: 'layout.historyEnabled',
			state: fromStore(watchHistoryEnabledStore)
		},
		{
			id: 'search-suggestions',
			label: 'layout.searchSuggestions',
			state: fromStore(interfaceSearchSuggestionsStore)
		},
		{
			id: 'expand-description',
			label: 'layout.expandDescription',
			state: fromStore(interfaceAutoExpandDesc)
		},
		{
			id: 'expand-chapters',
			label: 'layout.expandChapters',
			state: fromStore(interfaceAutoExpandChapters)
		},
		{
			id: 'expand-comments',
			label: 'layout.expandComments',
			state: fromStore(interfaceAutoExpandComments),
			// A phone always starts with the one line.
			show: () => !window.matchMedia('(max-width: 47.99rem)').matches
		},
		{
			id: 'hide-shorts',
			label: 'layout.hideShorts',
			state: fromStore(interfaceHideShorts),
			show: () => $backendInUseStore !== 'yt'
		},
		{
			id: 'preserve-translation',
			label: 'layout.preserveTranslation',
			state: fromStore(interfacePreserveTranslation)
		},
		{
			id: 'new-interface',
			label: 'newUi.setting',
			state: fromStore(newInterfaceStore),
			change: setNewInterface,
			show: () => !isTizenTv()
		},
		{
			id: 'mobile-back-button',
			label: 'layout.showMobileBackButton',
			state: fromStore(interfaceMobileBackButtonStore),
			show: () => isMobile()
		},
		{
			id: 'android-native-share',
			label: 'layout.androidNativeShare',
			state: fromStore(interfaceAndroidUseNativeShare),
			show: () => Capacitor.getPlatform() == 'android'
		},
		{
			id: 'custom-title-bar',
			label: 'layout.customTitleBar',
			state: fromStore(interfaceCustomTitleBar),
			change: setCustomTitleBar,
			show: () =>
				Capacitor.getPlatform() == 'electron' && !!window.electronAPI?.customTitleBarSupported
		}
	];

	const insecure = fromStore(interfaceAllowInsecureRequests);
	const showInsecure = $derived(
		Capacitor.isNativePlatform() &&
			(invalidInstance || invalidMaterialiousBackend || insecure.current)
	);
</script>

{#snippet toggleRow(id: string, label: string, checked: boolean, change: (value: boolean) => void)}
	<Field.Field orientation="horizontal">
		<Field.Label for={id}>{label}</Field.Label>
		<Switch
			class="data-[size=default]:h-[1.15rem] data-[size=default]:w-8"
			{id}
			{checked}
			onCheckedChange={change}
		/>
	</Field.Field>
{/snippet}

{#snippet choice(
	id: string,
	label: string,
	value: string | undefined | null,
	options: { label: string; value: string }[],
	change: (value: string) => void
)}
	<Field.Field class="min-w-0">
		<Field.Label for={id}>{label}</Field.Label>
		<Select.Root
			type="single"
			value={value ?? ''}
			onValueChange={(next) => next && next !== value && change(next)}
		>
			<Select.Trigger {id} class="w-full min-w-0">
				<span class="truncate">
					{options.find((option) => option.value === value)?.label ?? ''}
				</span>
			</Select.Trigger>
			<Select.Content>
				{#each options as option (option.value)}
					<Select.Item value={option.value} label={option.label} />
				{/each}
			</Select.Content>
		</Select.Root>
	</Field.Field>
{/snippet}

<div data-slot="settings-section" class="flex flex-col gap-6">
	<Field.Group>
		{#if isUnrestrictedPlatform()}
			{@render choice('backend', $_('backend'), $backendInUseStore, backends, setBackend)}

			{#if $backendInUseStore === 'ivg'}
				<form onsubmit={setInstance} class="flex flex-col gap-2">
					<Field.Field data-invalid={invalidInstance}>
						<Field.Label for="invidious-instance">{$_('invidiousInstance')}</Field.Label>
						<div class="flex gap-2">
							<Input
								id="invidious-instance"
								name="invidious-instance"
								type="text"
								aria-invalid={invalidInstance}
								bind:value={invidiousInstance}
							/>
							<Button
								type="submit"
								size="icon"
								variant="outline"
								aria-label={$_('invidiousInstance')}
							>
								<Check />
							</Button>
						</div>
						{#if invalidInstance}<Field.Error>{$_('invalidInstance')}</Field.Error>{/if}
					</Field.Field>
				</form>
				{#if canLogout || ((isOwnBackend()?.internalAuth || $materialiousBackendStore) && $invidiousInstanceStore)}
					<div class="flex flex-wrap gap-2">
						{@render logoutButton()}
						{#if (isOwnBackend()?.internalAuth || $materialiousBackendStore) && $invidiousInstanceStore}
							{#if !$invidiousAuthStore}
								<Button variant="outline" href={resolve('/(app)/login/invidious')}>
									<Link />
									{$_('linkInvidious')}
								</Button>
							{:else}
								<Button variant="outline" onclick={() => invidiousLogout()}>
									<Link2Off />
									{$_('unlinkInvidious')}
								</Button>
							{/if}
						{/if}
					</div>
				{/if}
			{:else if canLogout}
				<div class="flex flex-wrap gap-2">{@render logoutButton()}</div>
			{/if}
		{:else if canLogout}
			<div class="flex flex-wrap gap-2">{@render logoutButton()}</div>
		{/if}

		{#if showInsecure}
			{@render toggleRow(
				'allow-insecure-requests',
				$_('layout.allowInsecureRequests'),
				insecure.current,
				(value) => interfaceAllowInsecureRequests.set(value)
			)}
		{/if}

		{#if remoteMaterialiousSupported()}
			<form onsubmit={setMaterialiousInstance}>
				<Field.Field data-invalid={invalidMaterialiousBackend}>
					<Field.Label for="materialious-backend">{$_('materialiousBackendUrl')}</Field.Label>
					<div class="flex gap-2">
						<Input
							id="materialious-backend"
							name="materialious-backend"
							type="text"
							aria-invalid={invalidMaterialiousBackend}
							bind:value={materialiousBackend}
						/>
						{#if materialiousBackend}
							<Button
								type="button"
								size="icon"
								variant="outline"
								aria-label={$_('removeMaterialiousBackend')}
								onclick={removeMaterialiousInstance}
							>
								<X />
							</Button>
						{/if}
						<Button
							type="submit"
							size="icon"
							variant="outline"
							aria-label={$_('materialiousBackendUrl')}
						>
							<Check />
						</Button>
					</div>
					{#if invalidMaterialiousBackend}<Field.Error>{$_('invalidInstance')}</Field.Error>{/if}
				</Field.Field>
			</form>
		{/if}
	</Field.Group>

	<Field.Separator />

	<Field.Group>
		{#each toggles as row (row.id)}
			{#if !row.show || row.show()}
				{@render toggleRow(
					`interface-${row.id}`,
					$_(row.label),
					row.state.current,
					row.change ?? ((value) => (row.state.current = value))
				)}
			{/if}
		{/each}
	</Field.Group>

	<Field.Separator />

	<Field.Group>
		{@render choice('region', $_('region'), $interfaceRegionStore, regions, (value) =>
			interfaceRegionStore.set(value)
		)}
		{@render choice('letter-case', $_('letterCase'), $interfaceForceCase, cases, (value) =>
			interfaceForceCase.set(value as TitleCase)
		)}
		{@render choice(
			'default-page',
			$_('defaultPage'),
			currentPage,
			pages.map((page) => ({ label: page.name, value: page.href })),
			(value) => interfaceDefaultPage.set(value)
		)}
	</Field.Group>

	{#if !Capacitor.isNativePlatform()}
		<Field.Separator />
		<Field.Set>
			<Field.Legend variant="label">{$_('layout.bookmarklet')}</Field.Legend>
			<div>
				<Button variant="outline" onclick={async () => await shareURL(bookmarkletSaveToUrl())}>
					<Copy />
					{$_('copyUrl')}
				</Button>
			</div>
		</Field.Set>
	{/if}
</div>

{#snippet logoutButton()}
	{#if canLogout}
		<Button variant="outline" onclick={logout}>
			<LogOut />
			{$_('layout.logout')}
		</Button>
	{/if}
{/snippet}
