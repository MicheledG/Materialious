<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import { get } from 'svelte/store';
	import { _ } from '#lib/i18n/index';
	import { ensureNoTrailingSlash } from '#lib/utils';
	import {
		sponsorBlockCategoriesStore,
		sponsorBlockDisplayToastStore,
		sponsorBlockStore,
		sponsorBlockTimelineStore,
		sponsorBlockUrlStore
	} from '#lib/store';
	import * as Field from '#lib/newui/ui/field/index.js';
	import * as Select from '#lib/newui/ui/select/index.js';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import { Switch } from '#lib/newui/ui/switch/index.js';
	import {
		SPONSOR_CATEGORY_IDS,
		SPONSOR_CATEGORY_LABEL_KEYS,
		withSponsorMode,
		type SponsorMode
	} from '#lib/player/sponsorSkip';

	let instance = $state(get(sponsorBlockUrlStore));

	const categories = $derived(
		SPONSOR_CATEGORY_IDS.map((category) => ({
			category,
			name: $_(SPONSOR_CATEGORY_LABEL_KEYS[category])
		}))
	);

	const modes = $derived([
		{ label: $_('layout.sponsors.modeOff'), value: 'disabled' },
		{ label: $_('layout.sponsors.modeManual'), value: 'manual' },
		{ label: $_('layout.sponsors.modeAutomatic'), value: 'automatic' }
	]);

	// A value an older version stored: kept, shown, and replaced by whatever is picked.
	const optionsFor = (current: string) =>
		current === 'timeline'
			? [...modes, { label: $_('layout.sponsors.timeline'), value: 'timeline' }]
			: modes;

	function onSponsorSet(category: string, value: string) {
		sponsorBlockCategoriesStore.set(
			withSponsorMode(get(sponsorBlockCategoriesStore), category, value as SponsorMode | 'disabled')
		);
	}
</script>

<div data-slot="settings-section" class="flex flex-col gap-6">
	<Field.Group>
		<form
			class="flex items-end gap-2"
			onsubmit={(event: Event) => {
				event.preventDefault();
				sponsorBlockUrlStore.set(ensureNoTrailingSlash(instance));
			}}
		>
			<Field.Field class="min-w-0 flex-1">
				<Field.Label for="sponsorblock-instance">{$_('layout.instanceUrl')}</Field.Label>
				<Input
					id="sponsorblock-instance"
					name="sponsorblock-instance"
					type="text"
					bind:value={instance}
				/>
			</Field.Field>
			<Button type="submit" size="icon" aria-label={$_('newUi.settingsPage.save')}>
				<Check />
			</Button>
		</form>

		<Field.Field orientation="horizontal">
			<Field.Label for="sponsorblock-enabled">{$_('enabled')}</Field.Label>
			<Switch
				class="data-[size=default]:h-[1.15rem] data-[size=default]:w-8"
				id="sponsorblock-enabled"
				checked={$sponsorBlockStore}
				onCheckedChange={(value) => sponsorBlockStore.set(value)}
			/>
		</Field.Field>

		<Field.Field orientation="horizontal">
			<Field.Label for="sponsorblock-toast">{$_('layout.sponsors.disableToast')}</Field.Label>
			<Switch
				class="data-[size=default]:h-[1.15rem] data-[size=default]:w-8"
				id="sponsorblock-toast"
				checked={$sponsorBlockDisplayToastStore}
				onCheckedChange={(value) => sponsorBlockDisplayToastStore.set(value)}
			/>
		</Field.Field>

		<Field.Field orientation="horizontal">
			<Field.Label for="sponsorblock-timeline">{$_('layout.sponsors.disableTimeline')}</Field.Label>
			<Switch
				class="data-[size=default]:h-[1.15rem] data-[size=default]:w-8"
				id="sponsorblock-timeline"
				checked={$sponsorBlockTimelineStore}
				onCheckedChange={(value) => sponsorBlockTimelineStore.set(value)}
			/>
		</Field.Field>
	</Field.Group>

	<Field.Separator />

	<Field.Set>
		<Field.Legend>{$_('layout.sponsors.Catagories')}</Field.Legend>
		<Field.Group>
			{#each categories as sponsor (sponsor.category)}
				{@const current = $sponsorBlockCategoriesStore[sponsor.category] ?? 'disabled'}
				<Field.Field orientation="horizontal" class="flex-wrap">
					<Field.Label for={`sponsorblock-${sponsor.category}`} class="min-w-40">
						{sponsor.name}
					</Field.Label>
					<Select.Root
						type="single"
						value={current}
						onValueChange={(value) => onSponsorSet(sponsor.category, value)}
					>
						<Select.Trigger
							id={`sponsorblock-${sponsor.category}`}
							class="h-auto w-auto max-w-full min-w-[min(12rem,100%)] whitespace-normal *:data-[slot=select-value]:line-clamp-none"
						>
							{optionsFor(current).find((mode) => mode.value === current)?.label}
						</Select.Trigger>
						<Select.Content>
							{#each optionsFor(current) as mode (mode.value)}
								<Select.Item value={mode.value} label={mode.label} />
							{/each}
						</Select.Content>
					</Select.Root>
				</Field.Field>
			{/each}
		</Field.Group>
	</Field.Set>
</div>
