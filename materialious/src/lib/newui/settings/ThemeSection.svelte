<script lang="ts">
	import {
		getDynamicTheme,
		setAmoledTheme,
		setThemeColor,
		type ThemeColors,
		type ThemeKey
	} from '#lib/theme/index';
	import ui from 'beercss';
	import { colord } from 'colord';
	import Check from '@lucide/svelte/icons/check';
	import FileDown from '@lucide/svelte/icons/file-down';
	import FileUp from '@lucide/svelte/icons/file-up';
	import BookmarkPlus from '@lucide/svelte/icons/bookmark-plus';
	import Moon from '@lucide/svelte/icons/moon';
	import Sun from '@lucide/svelte/icons/sun';
	import X from '@lucide/svelte/icons/x';
	import { _ } from '#lib/i18n/index';
	import { get, fromStore } from 'svelte/store';
	import {
		customThemesStore,
		darkModeStore,
		interfaceAdvancedThemingStore,
		interfaceAmoledTheme,
		interfaceBorderRadiusStore,
		themeColorStore
	} from '#lib/store';
	import { isAndroidTv } from '#lib/utils';
	import { onMount, tick } from 'svelte';
	import { titleCase } from '#lib/letterCasing';
	import { presets, type CustomPreset, type Preset } from '#lib/theme/presets/index';
	import { parseThemeFile, serializeThemeFile } from '#lib/theme/themeFile';
	import { downloadStringAsFile } from '#lib/download';
	import { addToast } from '#lib/components/Toast.svelte';
	import { randomUuid } from '#lib/uuid';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import { Switch } from '#lib/newui/ui/switch/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';

	let colorPickerDebounce: ReturnType<typeof setTimeout>;

	let currentThemeColors: ThemeColors | undefined = $state();
	let activePresetId: Preset['id'] | undefined = $state();
	let nameDialogOpen = $state<'save' | 'export' | null>(null);
	let themeName = $state('');
	let allPresets = $derived([...$customThemesStore, ...presets]);
	const amoled = fromStore(interfaceAmoledTheme);

	const radii = [
		{ value: 0, label: 'none' },
		{ value: 0.25, label: 'slight' },
		{ value: 0.5, label: 'modern' },
		{ value: 1, label: 'rounded' }
	] as const;

	onMount(async () => {
		currentThemeColors = await getDynamicTheme();
	});

	function toHex(color: string | null | undefined) {
		return colord((color ?? '').trim() || '#000000').toHex();
	}

	async function setThemeColors() {
		await tick();

		currentThemeColors = await getDynamicTheme();
		interfaceAdvancedThemingStore.set(currentThemeColors);
	}

	function colorOnInput(hex: string, propetyKey: ThemeKey) {
		activePresetId = undefined;
		if (colorPickerDebounce) clearTimeout(colorPickerDebounce);

		colorPickerDebounce = setTimeout(async () => {
			setThemeColor(propetyKey, hex);
			await setThemeColors();
		}, 100);
	}

	function themeColorOnInput(hex: string) {
		activePresetId = undefined;
		if (colorPickerDebounce) clearTimeout(colorPickerDebounce);

		colorPickerDebounce = setTimeout(async () => {
			interfaceAdvancedThemingStore.set({});

			themeColorStore.set(hex);
			await tick();

			setAmoledTheme();
			currentThemeColors = await getDynamicTheme();
		}, 100);
	}

	async function toggleDarkMode() {
		activePresetId = undefined;
		const isDark = get(darkModeStore);

		interfaceAdvancedThemingStore.set({});

		if (isDark) {
			ui('mode', 'light');
			darkModeStore.set(false);
		} else {
			ui('mode', 'dark');
			darkModeStore.set(true);
		}

		currentThemeColors = await getDynamicTheme();
	}

	async function setAmoled(enabled: boolean) {
		activePresetId = undefined;
		interfaceAdvancedThemingStore.set({});
		interfaceAmoledTheme.set(enabled);
		await setThemeColors();
	}

	async function applyPreset(preset: Preset | CustomPreset) {
		activePresetId = preset.id;

		ui('mode', preset.dark ? 'dark' : 'light');
		darkModeStore.set(preset.dark);
		interfaceAdvancedThemingStore.set(preset.colors);

		if ('borderRadius' in preset) {
			interfaceBorderRadiusStore.set(preset.borderRadius);
		}

		await setThemeColors();
	}

	function getCurrentThemeColors(): ThemeColors {
		const stored = get(interfaceAdvancedThemingStore);
		if (Object.keys(stored).length > 0) return stored;
		return currentThemeColors ?? {};
	}

	async function saveCustomPreset(name: string) {
		const preset: CustomPreset = {
			id: randomUuid(),
			family: 'Custom',
			label: name,
			dark: get(darkModeStore) ?? false,
			colors: getCurrentThemeColors(),
			borderRadius: get(interfaceBorderRadiusStore)
		};

		customThemesStore.set([preset, ...get(customThemesStore)]);
		activePresetId = preset.id;

		addToast({
			data: {
				text: $_('layout.theme.themeSaved')
			}
		});
	}

	function exportTheme(name: string) {
		downloadStringAsFile(
			serializeThemeFile(
				name,
				getCurrentThemeColors(),
				get(darkModeStore) ?? false,
				get(interfaceBorderRadiusStore)
			),
			`materialious-theme-${name.replaceAll(' ', '-').toLowerCase()}.json`
		);

		addToast({
			data: {
				text: $_('layout.theme.themeExported')
			}
		});
	}

	function onExportClick() {
		const activeCustom = get(customThemesStore).find((preset) => preset.id === activePresetId);
		if (activeCustom) {
			exportTheme(activeCustom.label);
			return;
		}

		themeName = '';
		nameDialogOpen = 'export';
	}

	async function confirmName() {
		const name = themeName.trim() || 'My Theme';

		if (nameDialogOpen === 'save') {
			await saveCustomPreset(name);
		} else if (nameDialogOpen === 'export') {
			exportTheme(name);
		}

		nameDialogOpen = null;
	}

	async function importThemeFromFile(file: File) {
		const parsed = parseThemeFile(await file.text());

		if (!parsed) {
			addToast({
				data: {
					text: $_('layout.theme.themeImportFailed')
				}
			});
			return;
		}

		const preset: CustomPreset = {
			id: randomUuid(),
			family: 'Custom',
			...parsed
		};

		customThemesStore.set([preset, ...get(customThemesStore)]);

		await applyPreset(preset);

		addToast({
			data: {
				text: $_('layout.theme.themeImported')
			}
		});
	}

	function deleteCustomPreset(preset: CustomPreset) {
		customThemesStore.set(get(customThemesStore).filter((p) => p.id !== preset.id));

		if (activePresetId === preset.id) {
			activePresetId = undefined;
		}
	}
</script>

<div data-slot="settings-section" class="flex flex-col gap-6">
	<Field.Group>
		<div class="flex flex-wrap gap-2">
			<Button variant="outline" onclick={toggleDarkMode}>
				{#if !$darkModeStore}
					<Moon />
					{$_('layout.theme.darkMode')}
				{:else}
					<Sun />
					{$_('layout.theme.lightMode')}
				{/if}
			</Button>
		</div>

		<Field.Field orientation="horizontal">
			<Field.Label for="theme-color">{$_('layout.theme.color')}</Field.Label>
			<Input
				id="theme-color"
				type="color"
				class="h-9 w-16 shrink-0 p-1"
				value={toHex($themeColorStore)}
				oninput={(event) => themeColorOnInput(event.currentTarget.value)}
			/>
		</Field.Field>

		{#if $darkModeStore}
			<Field.Field orientation="horizontal">
				<Field.Label for="theme-amoled">{$_('layout.theme.AmoledTheme')}</Field.Label>
				<Switch
					class="data-[size=default]:h-[1.15rem] data-[size=default]:w-8"
					id="theme-amoled"
					checked={amoled.current}
					onCheckedChange={setAmoled}
				/>
			</Field.Field>
		{/if}
	</Field.Group>

	<Field.Separator />

	<Field.Set>
		<Field.Legend variant="label">{$_('layout.theme.borderRadius.borderRadius')}</Field.Legend>
		<div class="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-2">
			{#each radii as radius (radius.value)}
				<Button
					variant={$interfaceBorderRadiusStore == radius.value ? 'default' : 'outline'}
					aria-pressed={$interfaceBorderRadiusStore == radius.value}
					onclick={() => interfaceBorderRadiusStore.set(radius.value)}
				>
					{$_(`layout.theme.borderRadius.${radius.label}`)}
				</Button>
			{/each}
		</div>
	</Field.Set>

	{#if !isAndroidTv()}
		<Field.Separator />

		<Field.Set>
			<div class="flex flex-wrap items-center justify-between gap-2">
				<Field.Legend class="mb-0">{$_('layout.theme.presets')}</Field.Legend>
				<div class="flex gap-1">
					<Button
						variant="outline"
						size="icon"
						title={$_('layout.theme.saveAsPreset')}
						aria-label={$_('layout.theme.saveAsPreset')}
						onclick={() => {
							themeName = '';
							nameDialogOpen = 'save';
						}}
					>
						<BookmarkPlus />
					</Button>
					<Button
						variant="outline"
						size="icon"
						title={$_('layout.theme.exportTheme')}
						aria-label={$_('layout.theme.exportTheme')}
						onclick={onExportClick}
					>
						<FileDown />
					</Button>
					<Button
						variant="outline"
						size="icon"
						title={$_('layout.theme.importTheme')}
						aria-label={$_('layout.theme.importTheme')}
						onclick={() => document.getElementById('theme-import-input')?.click()}
					>
						<FileUp />
					</Button>
					<input
						id="theme-import-input"
						hidden
						accept=".json"
						type="file"
						onchange={async (event: Event) => {
							const files = (event.target as HTMLInputElement).files;
							if (files?.length === 0 || !files) return;

							await importThemeFromFile(files[0]);
							(event.target as HTMLInputElement).value = '';
						}}
					/>
				</div>
			</div>

			{#if nameDialogOpen}
				<form
					class="flex gap-2"
					onsubmit={(event) => {
						event.preventDefault();
						void confirmName();
					}}
				>
					<Input
						placeholder={$_('layout.theme.themeName')}
						aria-label={$_('layout.theme.themeName')}
						bind:value={themeName}
					/>
					<Button type="submit" variant="outline">
						<Check />
						{nameDialogOpen === 'save'
							? $_('layout.theme.saveAsPreset')
							: $_('layout.theme.exportTheme')}
					</Button>
				</form>
			{/if}

			<div
				class="grid max-h-64 grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2 overflow-y-auto"
			>
				{#each allPresets as preset (preset.id)}
					<div class="relative">
						<Button
							variant="outline"
							aria-pressed={activePresetId == preset.id}
							class={[
								'h-full w-full flex-col items-stretch justify-start gap-2 p-2 whitespace-normal',
								activePresetId == preset.id && 'ring-ring ring-2'
							]}
							onclick={() => applyPreset(preset)}
						>
							<span
								class="flex h-8 items-center gap-2 rounded-md px-2"
								style="background-color: {preset.colors['--surface-container-lowest'] ?? '#000'};"
							>
								<span
									class="size-4 rounded-full"
									style="background: {preset.colors['--primary'] ?? '#000'};"
								></span>
								<span
									class="size-4 rounded-full"
									style="background: {preset.colors['--secondary'] ?? '#000'};"
								></span>
								<span
									class="size-4 rounded-full"
									style="background: {preset.colors['--on-surface'] ?? '#fff'};"
								></span>
							</span>
							<span class="text-center break-words">{preset.label}</span>
						</Button>
						{#if preset.family === 'Custom'}
							<Button
								variant="ghost"
								size="icon-xs"
								class="absolute top-1 right-1 rounded-full"
								title={$_('layout.theme.deletePreset')}
								aria-label={$_('layout.theme.deletePreset')}
								onclick={() => deleteCustomPreset(preset as CustomPreset)}
							>
								<X />
							</Button>
						{/if}
					</div>
				{/each}
			</div>
		</Field.Set>

		<Field.Separator />

		<Field.Set>
			<Field.Legend>{$_('layout.theme.advanced')}</Field.Legend>
			{#if currentThemeColors}
				<Field.Group class="gap-4">
					{#each Object.entries(currentThemeColors) as [themeVar, themeColor] (themeVar)}
						<Field.Field orientation="horizontal">
							<Field.Label for={`theme-var${themeVar}`}>
								{titleCase(themeVar.replaceAll('--', '').replaceAll('-', ' '))}
							</Field.Label>
							<Input
								id={`theme-var${themeVar}`}
								type="color"
								class="h-9 w-16 shrink-0 p-1"
								value={toHex(themeColor?.toString())}
								oninput={(event) => colorOnInput(event.currentTarget.value, themeVar as ThemeKey)}
							/>
						</Field.Field>
					{/each}
				</Field.Group>
			{/if}
		</Field.Set>
	{/if}
</div>
