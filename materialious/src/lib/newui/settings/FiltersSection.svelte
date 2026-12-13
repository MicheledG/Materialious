<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import Copy from '@lucide/svelte/icons/copy';
	import Download from '@lucide/svelte/icons/download';
	import Plus from '@lucide/svelte/icons/plus';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import X from '@lucide/svelte/icons/x';
	import { Clipboard } from '@capacitor/clipboard';
	import type z from 'zod';
	import {
		loadContentFilterFromURL,
		zFilterGroup,
		zFilterOperatorEnum
	} from '#lib/filtering/index';
	import { ChannelSchema, VideoSchema, type SchemaStructure } from '#lib/filtering/schemas';
	import { _ } from '#lib/i18n/index';
	import { titleCase, camelCaseToHuman } from '#lib/letterCasing';
	import {
		filterContentListStore,
		filterContentUrlAutoUpdateStore,
		filterContentUrlStore,
		homeHiddenChannelsStore
	} from '#lib/store';
	import { resetHiddenChannels } from '#lib/home/homeFeed';
	import { addToast } from '#lib/components/Toast.svelte';
	import { downloadStringAsFile } from '#lib/download';
	import * as Alert from '#lib/newui/ui/alert/index.js';
	import * as Card from '#lib/newui/ui/card/index.js';
	import * as DropdownMenu from '#lib/newui/ui/dropdown-menu/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';
	import * as Select from '#lib/newui/ui/select/index.js';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import { Switch } from '#lib/newui/ui/switch/index.js';

	let remoteFilterListUrl: string = $state($filterContentUrlStore ?? '');
	let remoteError: string = $state('');

	type FilterType = 'channel' | 'video';

	const filterTypes: FilterType[] = ['channel', 'video'];

	const schema: Record<FilterType, SchemaStructure> = {
		channel: ChannelSchema,
		video: VideoSchema
	};

	let contentFilters = $state($filterContentListStore);

	filterContentListStore.subscribe((updatedFilterList) => (contentFilters = updatedFilterList));

	// Every edit is saved at once and stops the list from following its URL.
	function commit() {
		filterContentListStore.set(contentFilters);
		filterContentUrlAutoUpdateStore.set(false);
	}

	async function loadFilterList(event: Event) {
		event.preventDefault();

		remoteError = '';

		if (!remoteFilterListUrl) {
			remoteError = 'No URL specified';
			return;
		}

		try {
			contentFilters = await loadContentFilterFromURL(remoteFilterListUrl);
			filterContentListStore.set(contentFilters);
			filterContentUrlStore.set(remoteFilterListUrl);
			filterContentUrlAutoUpdateStore.set(false);
		} catch (errorMsg) {
			remoteError = (errorMsg as Error).message;
		}
	}

	function filtersAsJSON() {
		return JSON.stringify(
			{
				version: 'v2',
				createdFor: 'materialious',
				filterBy: contentFilters
			},
			null,
			2
		);
	}

	async function exportToClipboard() {
		await Clipboard.write({
			string: filtersAsJSON()
		});

		addToast({
			data: {
				text: $_('player.share.copiedSuccess')
			}
		});
	}

	function addFilter(type: FilterType) {
		if (!contentFilters) contentFilters = [];

		contentFilters.push({
			conditions: [],
			type
		});

		commit();
	}

	function removeFilter(filter: z.infer<typeof zFilterGroup>) {
		if (!contentFilters) contentFilters = [];

		contentFilters = contentFilters.filter((item) => item !== filter);

		commit();
	}

	type Option = { label: string; value: string };
</script>

{#snippet choice(
	id: string,
	label: string,
	value: string,
	options: Option[],
	onChange: (value: string) => void
)}
	<Field.Field>
		<Field.Label for={id}>{label}</Field.Label>
		<Select.Root type="single" {value} onValueChange={(next) => next && onChange(next)}>
			<Select.Trigger {id} class="w-full">
				{options.find((option) => option.value === value)?.label ?? value}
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
	<Alert.Root variant="destructive">
		<TriangleAlert />
		<Alert.Description>{$_('layout.backendEngine.warning')}</Alert.Description>
	</Alert.Root>

	<Button
		variant="outline"
		class="self-start"
		disabled={$homeHiddenChannelsStore.length === 0}
		onclick={() => {
			resetHiddenChannels();
			addToast({ data: { text: $_('newUi.home.hiddenChannelsReset'), icon: 'done' } });
		}}
	>
		{$_('newUi.home.resetHiddenChannels')}{$homeHiddenChannelsStore.length > 0
			? ` (${$homeHiddenChannelsStore.length})`
			: ''}
	</Button>

	<Field.Group>
		<form class="flex items-start gap-2" onsubmit={loadFilterList}>
			<Field.Field class="min-w-0 flex-1" data-invalid={remoteError !== '' ? 'true' : undefined}>
				<Field.Label for="filters-remote-url">{$_('layout.filter.url')}</Field.Label>
				<Input
					id="filters-remote-url"
					name="remote-url"
					type="text"
					aria-invalid={remoteError !== ''}
					bind:value={remoteFilterListUrl}
				/>
				{#if remoteError !== ''}<Field.Error>{remoteError}</Field.Error>{/if}
			</Field.Field>
			<Button
				type="submit"
				size="icon"
				class="mt-[1.625rem]"
				aria-label={$_('newUi.settingsPage.save')}
			>
				<Check />
			</Button>
		</form>

		{#if $filterContentUrlStore}
			<Field.Field orientation="horizontal">
				<Field.Label for="filters-auto-update">{$_('layout.filter.autoUpdate')}</Field.Label>
				<Switch
					class="data-[size=default]:h-[1.15rem] data-[size=default]:w-8"
					id="filters-auto-update"
					checked={$filterContentUrlAutoUpdateStore}
					onCheckedChange={(value) => filterContentUrlAutoUpdateStore.set(value)}
				/>
			</Field.Field>
		{/if}
	</Field.Group>

	{#if contentFilters && contentFilters.length > 0}
		<div class="flex flex-wrap gap-2">
			<Button
				variant="outline"
				class="h-auto max-w-full whitespace-normal"
				onclick={exportToClipboard}
			>
				<Copy />
				{$_('layout.export.exportToClipboard')}
			</Button>
			<Button
				variant="outline"
				class="h-auto max-w-full whitespace-normal"
				onclick={() => downloadStringAsFile(filtersAsJSON(), 'materialious-filters.json')}
			>
				<Download />
				{$_('layout.export.exportToFile')}
			</Button>
		</div>
	{/if}

	{#each contentFilters ?? [] as filter (filter)}
		<Card.Root>
			<Card.Content class="flex flex-col gap-4">
				<div class="flex items-end gap-2">
					<div class="min-w-0 flex-1">
						{@render choice(
							`filter-${contentFilters.indexOf(filter)}-type`,
							$_('layout.filter.contentType'),
							filter.type,
							filterTypes.map((filterType) => ({
								label: titleCase(filterType),
								value: filterType
							})),
							(value) => {
								filter.type = value as FilterType;
								commit();
							}
						)}
					</div>
					<Button
						variant="outline"
						size="icon"
						aria-label={$_('delete')}
						onclick={() => removeFilter(filter)}
					>
						<X />
					</Button>
				</div>

				{#each filter.conditions ?? [] as condition, conditionIndex (condition)}
					{@const base = `filter-${contentFilters.indexOf(filter)}-${conditionIndex}`}
					{@const fieldType = schema[filter.type][condition.field]}
					{#if conditionIndex > 0}
						<Field.Separator class="**:data-[slot=field-separator-content]:bg-card">
							{$_('newUi.settingsPage.and')}
						</Field.Separator>
					{:else}
						<Field.Separator />
					{/if}
					<Field.Group>
						<Field.Field>
							<Field.Label for={`${base}-note`}>{$_('newUi.settingsPage.note')}</Field.Label>
							<Input
								id={`${base}-note`}
								name="note"
								type="text"
								value={condition.note}
								oninput={(event) => {
									condition.note = event.currentTarget.value;
									commit();
								}}
							/>
						</Field.Field>

						{@render choice(
							`${base}-field`,
							$_('layout.filter.field'),
							condition.field,
							Object.keys(schema[filter.type]).map((key) => ({
								label: camelCaseToHuman(key),
								value: key
							})),
							(value) => {
								condition.field = value;
								commit();
							}
						)}

						{@render choice(
							`${base}-operator`,
							$_('layout.filter.operator'),
							condition.operator,
							zFilterOperatorEnum.options.map((operator) => ({ label: operator, value: operator })),
							(value) => {
								condition.operator = value as z.infer<typeof zFilterOperatorEnum>;
								commit();
							}
						)}

						{#each condition.values as conditionValue, index (index)}
							{#if index > 0}
								<Field.Separator class="**:data-[slot=field-separator-content]:bg-card">
									{$_('newUi.settingsPage.or')}
								</Field.Separator>
							{/if}
							<div class="flex items-end gap-2">
								<div class="min-w-0 flex-1">
									{#if fieldType === 'boolean'}
										{@render choice(
											`${base}-value-${index}`,
											$_('layout.filter.value'),
											String(conditionValue),
											[
												{ label: $_('newUi.settingsPage.true'), value: 'true' },
												{ label: $_('newUi.settingsPage.false'), value: 'false' }
											],
											(value) => {
												condition.values[index] = value;
												commit();
											}
										)}
									{:else if Array.isArray(fieldType)}
										{@render choice(
											`${base}-value-${index}`,
											$_('layout.filter.value'),
											String(conditionValue),
											(fieldType as string[]).map((value) => ({
												label: camelCaseToHuman(value),
												value
											})),
											(value) => {
												condition.values[index] = value;
												commit();
											}
										)}
									{:else}
										<Field.Field>
											<Field.Label for={`${base}-value-${index}`}>
												{$_('layout.filter.value')}
											</Field.Label>
											<Input
												id={`${base}-value-${index}`}
												name="value"
												type={fieldType === 'string' ? 'text' : 'number'}
												value={conditionValue}
												oninput={(event) => {
													condition.values[index] =
														fieldType === 'number'
															? Number(event.currentTarget.value)
															: event.currentTarget.value;
													commit();
												}}
											/>
										</Field.Field>
									{/if}
								</div>
								<Button
									variant="outline"
									size="icon"
									aria-label={$_('newUi.settingsPage.deleteValue')}
									onclick={() => {
										condition.values = condition.values.filter((item) => conditionValue !== item);
										commit();
									}}
								>
									<X />
								</Button>
							</div>
						{/each}

						<div class="flex flex-wrap gap-2">
							<Button
								variant="outline"
								class="h-auto max-w-full whitespace-normal"
								onclick={() => {
									condition.values.push('');
									commit();
								}}
							>
								<Plus />
								{$_('newUi.settingsPage.addOr')}
							</Button>
							<Button
								variant="outline"
								class="h-auto max-w-full whitespace-normal"
								onclick={() => {
									filter.conditions = filter.conditions.filter((item) => condition !== item);
									commit();
								}}
							>
								<X />
								{$_('newUi.settingsPage.deleteCondition')}
							</Button>
						</div>
					</Field.Group>
				{/each}

				<div>
					<Button
						variant="outline"
						class="h-auto max-w-full whitespace-normal"
						onclick={() => {
							filter.conditions.push({
								operator: 'equals',
								field: 'author',
								values: ['']
							});
							commit();
						}}
					>
						<Plus />
						{$_('layout.filter.addConditional')}
					</Button>
				</div>
			</Card.Content>
		</Card.Root>
	{/each}

	<div>
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button {...props} variant="outline">
						<Plus />
						{$_('layout.filter.addFilter')}
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content align="start">
				{#each filterTypes as filterType (filterType)}
					<DropdownMenu.Item onSelect={() => addFilter(filterType)}>
						{titleCase(filterType)}
					</DropdownMenu.Item>
				{/each}
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	</div>
</div>
