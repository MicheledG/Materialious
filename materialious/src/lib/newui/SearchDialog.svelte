<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import * as Dialog from '#lib/newui/ui/dialog/index.js';
	import SearchCommand from './SearchCommand.svelte';

	let { open = $bindable(false), initial = '' }: { open?: boolean; initial?: string } = $props();
</script>

<Dialog.Root bind:open>
	<!-- Focus goes back to the header field when the dialog closes, and that field opens the dialog on focus: keep it where it is. -->
	<Dialog.Content
		class="top-2 translate-y-0 overflow-hidden p-0 md:top-1/3"
		showCloseButton={false}
		onCloseAutoFocus={(event) => event.preventDefault()}
	>
		<Dialog.Header class="sr-only">
			<Dialog.Title>{$_('newUi.search')}</Dialog.Title>
		</Dialog.Header>
		<SearchCommand {initial} onpick={() => (open = false)} />
	</Dialog.Content>
</Dialog.Root>
