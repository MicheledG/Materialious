<script lang="ts">
	import { onMount } from 'svelte';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import Download from '@lucide/svelte/icons/download';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import { _ } from '#lib/i18n/index';
	import { getPublicEnv } from '#lib/env';
	import { updateChecksDisabled, updateState } from '#lib/stores/update';
	import { isDesktopUpdateBuild, loadUpdater } from '#lib/updater';
	import * as Alert from '#lib/newui/ui/alert/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { Progress } from '#lib/newui/ui/progress/index.js';
	import { Spinner } from '#lib/newui/ui/spinner/index.js';
	import { Switch } from '#lib/newui/ui/switch/index.js';

	const desktop = isDesktopUpdateBuild();
	const updater = loadUpdater();
	const installed = getPublicEnv('APP_VERSION');

	onMount(() => {
		void updater.then((loaded) => loaded?.watchUpdates?.());
	});

	async function check() {
		await (await updater)?.checkForUpdate($updateState.prompt);
	}

	async function install() {
		await (await updater)?.installUpdate();
	}

	async function toggleChecksDisabled() {
		const disabled = !$updateChecksDisabled;
		const loaded = await updater;
		// Desktop saves the choice in the main process, which then updates the store.
		if (loaded?.setUpdateChecksDisabled) await loaded.setUpdateChecksDisabled(disabled);
		else updateChecksDisabled.set(disabled);
	}

	async function toggleAutomatic() {
		await (await updater)?.setAutomaticUpdates?.(!$updateState.automatic);
	}

	const view = $derived.by(() => {
		const { status, version, progress, message, automatic } = $updateState;
		const installedText = $_('newUi.settingsPage.update.installed', { version: installed });
		switch (status) {
			case 'checking':
				return { title: $_('newUi.settingsPage.update.checking'), detail: installedText };
			case 'current':
				return { title: $_('newUi.settingsPage.update.upToDate'), detail: installedText };
			case 'available':
				return {
					title: $_('newUi.settingsPage.update.available', { version }),
					detail: installedText
				};
			case 'downloading':
				return {
					title: $_('newUi.settingsPage.update.downloading', { version }),
					detail: $_('newUi.settingsPage.update.downloaded', { percent: Math.round(progress ?? 0) })
				};
			case 'ready':
				return {
					title: $_('newUi.settingsPage.update.ready', { version }),
					detail: automatic
						? $_('newUi.settingsPage.update.installOnClose')
						: $_('newUi.settingsPage.update.restartToFinish')
				};
			case 'installing':
				return {
					title: desktop
						? $_('newUi.settingsPage.update.restarting')
						: $_('newUi.settingsPage.update.openingInstaller'),
					detail: $_('newUi.settingsPage.update.installing', { version })
				};
			case 'error':
				return {
					title: $_('newUi.settingsPage.update.failed'),
					detail: message ?? $_('newUi.settingsPage.update.wentWrong')
				};
			default:
				return { title: $_('newUi.settingsPage.update.updates'), detail: installedText };
		}
	});

	const failed = $derived($updateState.status === 'error');
	const canInstall = $derived(
		$updateState.status === 'available' || $updateState.status === 'ready'
	);
	const canCheck = $derived(['idle', 'current', 'error'].includes($updateState.status));
</script>

<div data-slot="settings-section" class="flex flex-col gap-6">
	<Alert.Root variant={failed ? 'destructive' : 'default'}>
		{#if failed}<CircleAlert />{:else if $updateState.status === 'current'}<CircleCheck
			/>{:else if $updateState.status === 'checking'}<Spinner />{:else}<RefreshCw />{/if}
		<Alert.Title>{view.title}</Alert.Title>
		<Alert.Description role={failed ? 'alert' : 'status'}>{view.detail}</Alert.Description>
	</Alert.Root>

	{#if $updateState.status === 'downloading'}
		<Progress
			value={$updateState.progress ?? 0}
			aria-label={$_('newUi.settingsPage.update.downloading', { version: $updateState.version })}
		/>
	{/if}

	{#if canInstall || canCheck}
		<div>
			{#if canInstall}
				<Button onclick={install} data-update-install>
					{#if desktop}<RotateCw />{:else}<Download />{/if}
					{desktop
						? $_('newUi.settingsPage.update.updateRestart')
						: $_('newUi.settingsPage.update.downloadInstall')}
				</Button>
			{:else}
				<Button variant="outline" onclick={check}>
					<RefreshCw />
					{$_('newUi.settingsPage.update.check')}
				</Button>
			{/if}
		</div>
	{/if}

	<Field.Group>
		<Field.Field orientation="horizontal">
			<Field.Label for="update-checks"
				>{$_('newUi.settingsPage.update.checkAutomatically')}</Field.Label
			>
			<Switch
				class="data-[size=default]:h-[1.15rem] data-[size=default]:w-8"
				id="update-checks"
				bind:checked={() => !$updateChecksDisabled, () => void toggleChecksDisabled()}
			/>
		</Field.Field>
		{#if desktop}
			<Field.Field orientation="horizontal">
				<Field.Label for="update-automatic">
					{$_('newUi.settingsPage.update.installAutomatically')}
				</Field.Label>
				<Switch
					class="data-[size=default]:h-[1.15rem] data-[size=default]:w-8"
					id="update-automatic"
					bind:checked={() => $updateState.automatic ?? false, () => void toggleAutomatic()}
					disabled={$updateState.status === 'installing'}
				/>
			</Field.Field>
		{/if}
	</Field.Group>
</div>
