<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import { get } from 'svelte/store';
	import { _ } from '#lib/i18n/index';
	import { ensureNoTrailingSlash } from '#lib/utils';
	import {
		deArrowEnabledStore,
		deArrowInstanceStore,
		deArrowThumbnailInstanceStore,
		deArrowTitlesOnly
	} from '#lib/store';
	import * as Field from '#lib/newui/ui/field/index.js';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import { Switch } from '#lib/newui/ui/switch/index.js';

	let instance = $state(get(deArrowInstanceStore));
	let thumbnailInstance = $state(get(deArrowThumbnailInstanceStore));
</script>

<div data-slot="settings-section" class="flex flex-col gap-6">
	<Field.Group>
		<form
			class="flex items-end gap-2"
			onsubmit={(event: Event) => {
				event.preventDefault();
				deArrowInstanceStore.set(ensureNoTrailingSlash(instance));
			}}
		>
			<Field.Field class="min-w-0 flex-1">
				<Field.Label for="dearrow-instance">{$_('layout.instanceUrl')}</Field.Label>
				<Input id="dearrow-instance" name="dearrow-instance" type="text" bind:value={instance} />
			</Field.Field>
			<Button type="submit" size="icon" aria-label={$_('newUi.settingsPage.save')}>
				<Check />
			</Button>
		</form>

		<form
			class="flex items-end gap-2"
			onsubmit={(event: Event) => {
				event.preventDefault();
				deArrowThumbnailInstanceStore.set(thumbnailInstance);
			}}
		>
			<Field.Field class="min-w-0 flex-1">
				<Field.Label for="dearrow-thumbnail-instance">
					{$_('layout.deArrow.thumbnailInstanceUrl')}
				</Field.Label>
				<Input
					id="dearrow-thumbnail-instance"
					name="dearrow-thumbnail-instance"
					type="text"
					bind:value={thumbnailInstance}
				/>
			</Field.Field>
			<Button type="submit" size="icon" aria-label={$_('newUi.settingsPage.save')}>
				<Check />
			</Button>
		</form>

		<Field.Field orientation="horizontal">
			<Field.Label for="dearrow-titles-only">{$_('layout.deArrow.titleOnly')}</Field.Label>
			<Switch
				class="data-[size=default]:h-[1.15rem] data-[size=default]:w-8"
				id="dearrow-titles-only"
				checked={$deArrowTitlesOnly}
				onCheckedChange={(value) => deArrowTitlesOnly.set(value)}
			/>
		</Field.Field>

		<Field.Field orientation="horizontal">
			<Field.Label for="dearrow-enabled">{$_('enabled')}</Field.Label>
			<Switch
				class="data-[size=default]:h-[1.15rem] data-[size=default]:w-8"
				id="dearrow-enabled"
				checked={$deArrowEnabledStore}
				onCheckedChange={(value) => deArrowEnabledStore.set(value)}
			/>
		</Field.Field>
	</Field.Group>
</div>
