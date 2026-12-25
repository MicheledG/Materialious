<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import * as Dialog from '#lib/newui/ui/dialog/index.js';
	import SearchCommand from './SearchCommand.svelte';

	let { open = $bindable(false), initial = '' }: { open?: boolean; initial?: string } = $props();
</script>

<Dialog.Root bind:open>
	<Dialog.Content
		class="top-2 translate-y-0 overflow-hidden p-0 md:top-1/3"
		showCloseButton={false}
	>
		<Dialog.Header class="sr-only">
			<Dialog.Title>{$_('newUi.search')}</Dialog.Title>
		</Dialog.Header>
		<SearchCommand {initial} onpick={() => (open = false)} />
	</Dialog.Content>
</Dialog.Root>
