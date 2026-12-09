<script lang="ts">
	import { _, locale } from '#lib/i18n/index';
	import { videoLength } from '#lib/numbers';
	import { sleepTimerShakeToReset, sleepTimerVibrateBeforeEnd } from '#lib/stores/player';
	import { padTime } from '#lib/time';
	import { Button } from '#lib/newui/ui/button/index.js';
	import { Checkbox } from '#lib/newui/ui/checkbox/index.js';
	import * as Dialog from '#lib/newui/ui/dialog/index.js';
	import { Label } from '#lib/newui/ui/label/index.js';

	const maxDefaultSeconds = 15 * 60;
	const quickMinutes = [5, 10, 30];
	const presetMinutes = [...quickMinutes, 60, 120];

	let {
		open = $bindable(false),
		showAndroidOptions,
		videoDuration,
		pauseTimerRemaining,
		addPauseTimer,
		disablePauseTimer
	}: {
		open?: boolean;
		showAndroidOptions: boolean;
		videoDuration: number;
		pauseTimerRemaining: number;
		addPauseTimer: (seconds: number) => void;
		disablePauseTimer: () => void;
	} = $props();

	const active = $derived(pauseTimerRemaining > 0);
	const defaultSeconds = $derived(
		Math.max(1, Math.round(Math.min(videoDuration / 2, maxDefaultSeconds)))
	);
	const countdown = $derived(padTime(videoLength(active ? pauseTimerRemaining : defaultSeconds)));

	function formatPreset(minutes: number) {
		const hours = minutes >= 60;
		return new Intl.NumberFormat($locale, {
			style: 'unit',
			unit: hours ? 'hour' : 'minute',
			unitDisplay: 'short'
		}).format(hours ? minutes / 60 : minutes);
	}

	function startOrAdd(seconds: number) {
		const starting = !active;
		addPauseTimer(seconds);
		if (starting) open = false;
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="max-w-sm">
		<Dialog.Header>
			<Dialog.Title>{$_('player.pauseTimer')}</Dialog.Title>
		</Dialog.Header>

		<div class="text-center text-5xl font-semibold tabular-nums" role="timer">{countdown}</div>

		<div class="grid grid-cols-3 gap-2">
			{#each active ? quickMinutes : presetMinutes as minutes (minutes)}
				<Button
					variant="secondary"
					class={minutes >= 60 ? 'col-span-1' : undefined}
					onclick={() => startOrAdd(minutes * 60)}
				>
					{active
						? $_('player.pauseTimerAddTime', { time: formatPreset(minutes) })
						: formatPreset(minutes)}
				</Button>
			{/each}
		</div>

		<Button
			variant={active ? 'outline' : 'default'}
			onclick={() => {
				if (active) {
					disablePauseTimer();
					open = false;
				} else {
					startOrAdd(defaultSeconds);
				}
			}}
		>
			{$_(active ? 'player.pauseTimerDisable' : 'player.pauseTimerStart')}
		</Button>

		{#if showAndroidOptions}
			<div class="flex flex-col gap-3">
				<div class="flex items-center gap-2">
					<Checkbox id="sleep-shake" bind:checked={$sleepTimerShakeToReset} />
					<Label for="sleep-shake">{$_('player.pauseTimerShakeToReset')}</Label>
				</div>
				<div class="flex items-center gap-2">
					<Checkbox id="sleep-vibrate" bind:checked={$sleepTimerVibrateBeforeEnd} />
					<Label for="sleep-vibrate">{$_('player.pauseTimerVibrateBeforeEnd')}</Label>
				</div>
			</div>
		{/if}
	</Dialog.Content>
</Dialog.Root>
