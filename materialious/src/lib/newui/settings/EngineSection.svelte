<script lang="ts">
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { get } from 'svelte/store';
	import { _ } from '#lib/i18n/index';
	import {
		engineCooldownYTStore,
		engineCullYTStore,
		engineFallbacksStore,
		engineMaxConcurrentChannelsStore,
		backendInUseStore
	} from '#lib/store';
	import { useEngineFallback, type EngineFallback } from '#lib/api/misc';
	import * as Alert from '#lib/newui/ui/alert/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';
	import { Input } from '#lib/newui/ui/input/index.js';
	import { Switch } from '#lib/newui/ui/switch/index.js';

	const engineFallbacks: EngineFallback[] = [
		'Channel',
		'ChannelContent',
		'Comments',
		'ResolveUrl',
		'Search',
		'SearchSuggestions',
		'Video',
		'Playlist'
	];

	function setFallback(fallback: EngineFallback, enabled: boolean) {
		let enabledFallbacks = get(engineFallbacksStore);

		if (!enabled) {
			enabledFallbacks = enabledFallbacks.filter((item) => item !== fallback);
		} else if (!enabledFallbacks.includes(fallback)) {
			enabledFallbacks = [...enabledFallbacks, fallback];
		}

		engineFallbacksStore.set(enabledFallbacks);
	}
</script>

<div data-slot="settings-section" class="flex flex-col gap-6">
	<Alert.Root variant="destructive">
		<TriangleAlert />
		<Alert.Description>{$_('layout.backendEngine.warning')}</Alert.Description>
	</Alert.Root>

	{#if $backendInUseStore === 'yt'}
		<Field.Set>
			<Field.Legend>Feed</Field.Legend>
			<Field.Group>
				<Field.Field>
					<Field.Label for="engine-cull">{$_('layout.backendEngine.cull')}</Field.Label>
					<Input
						id="engine-cull"
						name="cull"
						type="number"
						value={$engineCullYTStore}
						oninput={(event) => engineCullYTStore.set(Number(event.currentTarget.value))}
					/>
				</Field.Field>
				<Field.Field>
					<Field.Label for="engine-cooldown">{$_('layout.backendEngine.cooldown')}</Field.Label>
					<Input
						id="engine-cooldown"
						name="cooldown"
						type="number"
						value={$engineCooldownYTStore}
						oninput={(event) => engineCooldownYTStore.set(Number(event.currentTarget.value))}
					/>
				</Field.Field>
				<Field.Field>
					<Field.Label for="engine-concurrent">{$_('layout.backendEngine.concurrent')}</Field.Label>
					<Input
						id="engine-concurrent"
						name="concurrent"
						type="number"
						min="1"
						max="4"
						value={Math.min(4, $engineMaxConcurrentChannelsStore)}
						oninput={(event) =>
							engineMaxConcurrentChannelsStore.set(Number(event.currentTarget.value))}
					/>
				</Field.Field>
			</Field.Group>
		</Field.Set>
	{:else}
		<Field.Set>
			<Field.Legend>{$_('layout.backendEngine.fallbacks')}</Field.Legend>
			<Field.Group>
				{#each engineFallbacks as fallback (fallback)}
					<!-- Reading the store makes the switch follow it; useEngineFallback also checks the platform. -->
					{@const enabled = $engineFallbacksStore && useEngineFallback(fallback)}
					<Field.Field orientation="horizontal">
						<Field.Label for={`engine-fallback-${fallback}`}>{fallback}</Field.Label>
						<Switch
							class="data-[size=default]:h-[1.15rem] data-[size=default]:w-8"
							id={`engine-fallback-${fallback}`}
							checked={enabled}
							onCheckedChange={(value) => setFallback(fallback, value)}
						/>
					</Field.Field>
				{/each}
			</Field.Group>
		</Field.Set>
	{/if}
</div>
