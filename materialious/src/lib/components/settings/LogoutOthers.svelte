<script lang="ts">
	import { _ } from '#lib/i18n/index';
	import { logoutOtherDevices } from '#lib/api/backend/devices';
	import { addToast } from '#lib/components/Toast.svelte';

	let busy = $state(false);

	async function confirm() {
		busy = true;
		const done = await logoutOtherDevices();
		busy = false;
		addToast({
			data: { text: $_(done ? 'layout.logoutOthersDone' : 'layout.logoutOthersFailed') }
		});
	}
</script>

<nav class="no-space">
	<button class="secondary" data-ui="#logout-others-dialog" data-testid="logout-others">
		<i>devices_off</i>
		<span>{$_('layout.logoutOthers')}</span>
	</button>
</nav>

<dialog class="surface-container-high" id="logout-others-dialog">
	<h6>{$_('layout.logoutOthersTitle')}</h6>
	<p>{$_('layout.logoutOthersBody')}</p>
	<nav class="right-align no-space">
		<button class="transparent link" data-ui="#logout-others-dialog">{$_('cancel')}</button>
		<button
			class="transparent link"
			data-ui="#logout-others-dialog"
			disabled={busy}
			onclick={confirm}
			data-testid="logout-others-confirm"
		>
			{$_('layout.logoutOthers')}
		</button>
	</nav>
</dialog>
