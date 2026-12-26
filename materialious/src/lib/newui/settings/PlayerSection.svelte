<script lang="ts">
	import { titleCase } from '#lib/letterCasing';
	import { effectivePlaybackSpeed } from '#lib/player/playbackSpeed';
	import { Capacitor } from '@capacitor/core';
	import ISO6391 from 'iso-639-1';
	import { fromStore } from 'svelte/store';
	import { _, locale } from '#lib/i18n/index';
	import { languageName } from '#lib/languageNames';
	import {
		backendInUseStore,
		interfaceWatchOnYouTubeButton,
		playerAlwaysLoopStore,
		playerAudioOnlyByDefault,
		playerAndroidAutoFullscreen,
		playerAndroidRotateOnTilt,
		playerAndroidLockOrientation,
		playerAndroidPauseOnNetworkChange,
		playerAndroidAutoPip,
		playerAutoPlayStore,
		playerAutoplayNextByDefaultStore,
		playerDefaultLanguage,
		playerDefaultPlaybackSpeed,
		playerDefaultQualityStore,
		playerMiniplayerEnabled,
		playerPreferMuxedStore,
		playerProxyVideosStore,
		playerSavePlaybackPositionStore,
		playerTheatreModeByDefaultStore,
		playerFitScreenByDefaultStore,
		playerYouTubeEmbedFallback,
		playerYouTubeJsAlways,
		playerYouTubeJsFallback
	} from '#lib/store';
	import { playbackRates } from '#lib/player/index';
	import { isUnrestrictedPlatform } from '#lib/backend';
	import { Switch } from '#lib/newui/ui/switch/index.js';
	import * as Field from '#lib/newui/ui/field/index.js';
	import * as Select from '#lib/newui/ui/select/index.js';
	import CaptionRules from './CaptionRules.svelte';

	const canChooseLocal = $derived($backendInUseStore === 'ivg' && isUnrestrictedPlatform());
	const playbackFallback = $derived.by(() => {
		if (!canChooseLocal) return $playerYouTubeEmbedFallback ? 'embed' : 'disabled';
		if ($playerYouTubeJsAlways) {
			return $playerYouTubeEmbedFallback ? 'alwaysEmbed' : 'always';
		}
		if ($playerYouTubeEmbedFallback) return 'localEmbed';
		return $playerYouTubeJsFallback ? 'local' : 'disabled';
	});

	// The stored value stays the English name in lower case.
	const languages = $derived([
		{ label: $_('newUi.originalLanguage'), value: 'original' },
		...ISO6391.getAllCodes()
			.map((code) => ({
				label: languageName(code, $locale, titleCase(ISO6391.getName(code))),
				value: ISO6391.getName(code).toLocaleLowerCase()
			}))
			.sort((a, b) => a.label.localeCompare(b.label, $locale))
	]);

	const qualities = [
		{ label: $_('player.controls.auto'), value: 'auto' },
		{ label: '144p', value: '144' },
		{ label: '240p', value: '240' },
		{ label: '360p (SD)', value: '360' },
		{ label: '480p (SD+)', value: '480' },
		{ label: '720p (HD)', value: '720' },
		{ label: '1080p (Full HD)', value: '1080' },
		{ label: '1440p (2K)', value: '1440' },
		{ label: '2160p (4K UHD)', value: '2160' }
	];

	const speeds = playbackRates.map((rate) => ({ label: `x${rate}`, value: rate.toString() }));

	const fallbacks = $derived([
		{ label: $_('disabled'), value: 'disabled' },
		...(canChooseLocal
			? [
					{ label: $_('layout.player.localPlayback'), value: 'local' },
					{ label: $_('layout.player.localPlaybackThenEmbed'), value: 'localEmbed' },
					{ label: $_('layout.player.alwaysUseLocalPlayback'), value: 'always' },
					{ label: $_('layout.player.alwaysUseLocalPlaybackThenEmbed'), value: 'alwaysEmbed' }
				]
			: [{ label: $_('layout.player.youtubeEmbedFallback'), value: 'embed' }])
	]);

	function setPlaybackFallback(value: string) {
		if (canChooseLocal) {
			playerYouTubeJsFallback.set(value !== 'disabled');
			playerYouTubeJsAlways.set(value === 'always' || value === 'alwaysEmbed');
		}
		playerYouTubeEmbedFallback.set(
			value === 'embed' || value === 'localEmbed' || value === 'alwaysEmbed'
		);
	}

	const android = Capacitor.getPlatform() === 'android';

	const toggles = [
		{ id: 'audio-only', label: 'player.audioOnly', state: fromStore(playerAudioOnlyByDefault) },
		{ id: 'mini', label: 'layout.player.miniPlayer', state: fromStore(playerMiniplayerEnabled) },
		{ id: 'autoplay', label: 'layout.player.autoPlay', state: fromStore(playerAutoPlayStore) },
		{ id: 'loop', label: 'layout.player.alwaysLoopVideo', state: fromStore(playerAlwaysLoopStore) },
		{
			id: 'watch-on-youtube',
			label: 'layout.watchOnYouTubeButton',
			state: fromStore(interfaceWatchOnYouTubeButton)
		},
		{
			id: 'android-fullscreen',
			label: 'layout.player.autoFullscreen',
			state: fromStore(playerAndroidAutoFullscreen),
			show: () => android
		},
		{
			id: 'android-rotate',
			label: 'layout.player.rotateOnTilt',
			state: fromStore(playerAndroidRotateOnTilt),
			show: () => android
		},
		{
			id: 'android-lock',
			label: 'layout.player.lockOrientation',
			state: fromStore(playerAndroidLockOrientation),
			show: () => android
		},
		{
			id: 'android-network',
			label: 'layout.player.networkChangePause',
			state: fromStore(playerAndroidPauseOnNetworkChange),
			show: () => android
		},
		{
			id: 'android-pip',
			label: 'layout.player.androidAutoPip',
			state: fromStore(playerAndroidAutoPip),
			show: () => android
		},
		{
			id: 'proxy',
			label: 'layout.player.proxyVideos',
			state: fromStore(playerProxyVideosStore),
			show: () => isUnrestrictedPlatform() && $backendInUseStore === 'ivg'
		},
		{ id: 'muxed', label: 'layout.player.preferMuxed', state: fromStore(playerPreferMuxedStore) },
		{
			id: 'save-position',
			label: 'layout.player.savePlaybackPosition',
			state: fromStore(playerSavePlaybackPositionStore)
		},
		{
			id: 'fit-screen',
			label: 'layout.player.fitScreenByDefault',
			state: fromStore(playerFitScreenByDefaultStore),
			show: () => !android
		},
		{
			id: 'theatre',
			label: 'layout.player.theatreModeByDefault',
			state: fromStore(playerTheatreModeByDefaultStore),
			// The old view hides this one on small screens (BeerCSS "m l").
			cls: 'hidden md:flex'
		},
		{
			id: 'autoplay-next',
			label: 'layout.player.autoPlayNextByDefault',
			state: fromStore(playerAutoplayNextByDefaultStore)
		}
	];
</script>

{#snippet choice(
	id: string,
	label: string,
	value: string | undefined | null,
	options: { label: string; value: string }[],
	change: (value: string) => void
)}
	<Field.Field class="min-w-0">
		<Field.Label for={id}>{label}</Field.Label>
		<Select.Root
			type="single"
			value={value ?? ''}
			onValueChange={(next) => next && next !== value && change(next)}
		>
			<Select.Trigger {id} class="w-full min-w-0">
				<span class="truncate">
					{options.find((option) => option.value === value)?.label ?? value ?? ''}
				</span>
			</Select.Trigger>
			<Select.Content>
				{#each options as option (option.value)}
					<Select.Item value={option.value} label={option.label} />
				{/each}
			</Select.Content>
		</Select.Root>
	</Field.Field>
{/snippet}

<div data-slot="settings-section" class="flex flex-col gap-6">
	<Field.Group>
		{@render choice(
			'player-language',
			$_('player.defaultLanguage'),
			$playerDefaultLanguage,
			languages,
			(value) => playerDefaultLanguage.set(value)
		)}
		{@render choice(
			'player-quality',
			$_('player.preferredQuality'),
			$playerDefaultQualityStore,
			qualities,
			(value) => playerDefaultQualityStore.set(value)
		)}
		{@render choice(
			'player-speed',
			$_('layout.player.defaultPlaybackSpeed'),
			effectivePlaybackSpeed($playerDefaultPlaybackSpeed).toString(),
			speeds,
			(value) => playerDefaultPlaybackSpeed.set(Number(value))
		)}
		{@render choice(
			'player-fallback',
			$_('layout.player.playbackFallback'),
			playbackFallback,
			fallbacks,
			setPlaybackFallback
		)}
	</Field.Group>

	<Field.Separator />

	<CaptionRules />

	<Field.Separator />

	<Field.Group>
		{#each toggles as row (row.id)}
			{#if !row.show || row.show()}
				<Field.Field orientation="horizontal" class={row.cls}>
					<Field.Label for={`player-${row.id}`}>{$_(row.label)}</Field.Label>
					<Switch
						id={`player-${row.id}`}
						checked={row.state.current}
						onCheckedChange={(value) => (row.state.current = value)}
					/>
				</Field.Field>
			{/if}
		{/each}
	</Field.Group>
</div>
