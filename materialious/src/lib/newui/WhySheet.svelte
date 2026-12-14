<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { _ } from '#lib/i18n/index';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Dialog from '#lib/newui/ui/dialog/index.js';
	import * as Sheet from '#lib/newui/ui/sheet/index.js';

	let {
		open = $bindable(false),
		title,
		reason,
		onShowLess,
		onNotInterested
	}: {
		open: boolean;
		/** The video's title. */
		title: string;
		/** The sentence saying why Home shows it. */
		reason: string;
		onShowLess: () => void;
		onNotInterested: () => void;
	} = $props();

	// A dialog on a desktop, a sheet from the bottom on a phone.
	const compact = new MediaQuery('max-width: 47.99rem');

	function act(action: () => void) {
		open = false;
		action();
	}
</script>

{#snippet actions()}
	<div class="flex flex-col gap-2 sm:flex-row sm:justify-end">
		<Button variant="outline" onclick={() => act(onShowLess)}>{$_('newUi.home.showLess')}</Button>
		<Button variant="outline" onclick={() => act(onNotInterested)}>
			{$_('newUi.home.notInterested')}
		</Button>
	</div>
{/snippet}

{#if compact.current}
	<Sheet.Root bind:open>
		<Sheet.Content side="bottom" class="mx-auto w-full max-w-lg gap-4 rounded-t-xl p-4">
			<Sheet.Header class="p-0 pr-10">
				<Sheet.Title>{$_('newUi.home.why')}</Sheet.Title>
				<Sheet.Description class="line-clamp-2">{title}</Sheet.Description>
			</Sheet.Header>
			<p class="text-sm">{reason}</p>
			{@render actions()}
		</Sheet.Content>
	</Sheet.Root>
{:else}
	<Dialog.Root bind:open>
		<Dialog.Content class="max-w-md">
			<Dialog.Header>
				<Dialog.Title>{$_('newUi.home.why')}</Dialog.Title>
				<Dialog.Description class="line-clamp-2">{title}</Dialog.Description>
			</Dialog.Header>
			<p class="text-sm">{reason}</p>
			{@render actions()}
		</Dialog.Content>
	</Dialog.Root>
{/if}
