<script lang="ts">
	import DevicesIcon from '@lucide/svelte/icons/monitor-off';
	import { _ } from '#lib/i18n/index';
	import { logoutOtherDevices } from '#lib/api/backend/devices';
	import { addToast } from '#lib/components/Toast.svelte';
	import * as AlertDialog from '#lib/newui/ui/alert-dialog/index.js';
	import { Button } from '#lib/newui/ui/button/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';

	let open = $state(false);
	let busy = $state(false);

	async function confirm() {
		busy = true;
		const done = await logoutOtherDevices();
		busy = false;
		open = false;
		addToast({
			data: { text: $_(done ? 'layout.logoutOthersDone' : 'layout.logoutOthersFailed') }
		});
	}
</script>

<Field.Set>
	<div
		class="flex flex-wrap gap-2 [&>button]:h-auto [&>button]:min-h-9 [&>button]:max-w-full [&>button]:py-1.5 [&>button]:whitespace-normal"
	>
		<Button variant="outline" onclick={() => (open = true)} data-testid="logout-others">
			<DevicesIcon />{$_('layout.logoutOthers')}
		</Button>
	</div>
</Field.Set>

<AlertDialog.Root bind:open>
	<AlertDialog.Content class="sm:max-w-sm">
		<AlertDialog.Header>
			<AlertDialog.Title>{$_('layout.logoutOthersTitle')}</AlertDialog.Title>
			<AlertDialog.Description>{$_('layout.logoutOthersBody')}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel disabled={busy}>{$_('cancel')}</AlertDialog.Cancel>
			<AlertDialog.Action
				disabled={busy}
				data-testid="logout-others-confirm"
				onclick={(event: Event) => {
					event.preventDefault();
					void confirm();
				}}
			>
				{#if busy}<Spinner />{/if}
				{$_('layout.logoutOthers')}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
