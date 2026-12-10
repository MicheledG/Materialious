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

	let instance = $state(get(sponsorBlockUrlStore));

	const categories = $derived([
		{ name: $_('layout.sponsors.sponsor'), category: 'sponsor' },
		{ name: $_('layout.sponsors.unpaidSelfPromotion'), category: 'selfpromo' },
		{ name: $_('layout.sponsors.interactionReminder'), category: 'interaction' },
		{ name: $_('layout.sponsors.intermissionIntroAnimation'), category: 'intro' },
		{ name: $_('layout.sponsors.credits'), category: 'outro' },
		{ name: $_('layout.sponsors.preViewRecapHook'), category: 'preview' },
		{ name: $_('layout.sponsors.tangentJokes'), category: 'filler' }
	]);

	const modes = $derived([
		{ label: $_('disabled'), value: 'disabled' },
		{ label: $_('layout.sponsors.automatic'), value: 'automatic' },
		{ label: $_('layout.sponsors.manual'), value: 'manual' },
		{ label: $_('layout.sponsors.timeline'), value: 'timeline' }
	]);

	function onSponsorSet(category: string, givenValue: string) {
		const value = givenValue as 'automatic' | 'manual' | 'timeline' | 'disabled';

		const current = get(sponsorBlockCategoriesStore);

		if (value !== 'disabled') {
			current[category] = value;
		} else {
			delete current[category];
		}

		sponsorBlockCategoriesStore.set(current);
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
						<Select.Trigger id={`sponsorblock-${sponsor.category}`} class="w-40">
							{modes.find((mode) => mode.value === current)?.label}
						</Select.Trigger>
						<Select.Content>
							{#each modes as mode (mode.value)}
								<Select.Item value={mode.value} label={mode.label} />
							{/each}
						</Select.Content>
					</Select.Root>
				</Field.Field>
			{/each}
		</Field.Group>
	</Field.Set>
</div>
