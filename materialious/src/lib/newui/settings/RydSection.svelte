<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import { get } from 'svelte/store';
	import { _ } from '#lib/i18n/index';
	import { ensureNoTrailingSlash } from '#lib/utils';
	import { returnYTDislikesInstanceStore, returnYtDislikesStore } from '#lib/store';
	import * as Field from '#lib/newui/ui/field/index.js';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import { Switch } from '#lib/newui/ui/switch/index.js';

	let instance = $state(get(returnYTDislikesInstanceStore));
</script>

<div data-slot="settings-section" class="flex flex-col gap-6">
	<Field.Group>
		<form
			class="flex items-end gap-2"
			onsubmit={(event: Event) => {
				event.preventDefault();
				returnYTDislikesInstanceStore.set(ensureNoTrailingSlash(instance));
			}}
		>
			<Field.Field class="min-w-0 flex-1">
				<Field.Label for="ryd-instance">{$_('layout.instanceUrl')}</Field.Label>
				<Input id="ryd-instance" name="returnyt-instance" type="text" bind:value={instance} />
			</Field.Field>
			<Button type="submit" size="icon" aria-label={$_('newUi.settingsPage.save')}>
				<Check />
			</Button>
		</form>

		<Field.Field orientation="horizontal">
			<Field.Label for="ryd-enabled">{$_('enabled')}</Field.Label>
			<Switch
				class="data-[size=default]:h-[1.15rem] data-[size=default]:w-8"
				id="ryd-enabled"
				checked={$returnYtDislikesStore}
				onCheckedChange={(value) => returnYtDislikesStore.set(value)}
			/>
		</Field.Field>
	</Field.Group>
</div>
