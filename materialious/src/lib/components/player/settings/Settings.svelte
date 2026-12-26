<script lang="ts" module>
	import type shaka from 'shaka-player/dist/shaka-player.ui';

	let playerCurrentVideoTrack: shaka.extern.VideoTrack | undefined = $state(undefined);
	let playerCurrentAudioTrack: shaka.extern.AudioTrack | undefined = $state(undefined);

	export function setActiveVideoTrack(player: shaka.Player) {
		const videoTracks = player.getVideoTracks();
		playerCurrentVideoTrack = videoTracks.find((track) => track.active);
	}

	export function setActiveAudioTrack(player: shaka.Player) {
		const audioTracks = player.getAudioTracks();
		playerCurrentAudioTrack = audioTracks.find((track) => track.active);
	}
</script>

<script lang="ts">
	import { _, locale } from '#lib/i18n/index';
	import { audioName } from '#lib/languageNames';
	import { SvelteSet } from 'svelte/reactivity';
	import { untrack } from 'svelte';
	import ISO6391 from 'iso-639-1';
	import { playbackRates } from '#lib/player/index';

	let {
		player,
		playerElement,
		audioOnly,
		onAudioOnlyChange,
		actions = []
	}: {
		player: shaka.Player;
		playerElement: HTMLMediaElement;
		audioOnly: boolean;
		onAudioOnlyChange: (value: boolean) => void;
		/** Controls a narrow player has no room for on its bar. */
		actions?: { icon: string; label: string; run: () => void }[];
	} = $props();

	let playerSettings: 'quality' | 'speed' | 'language' | 'root' = $state('root');
	// The video keeps its loop while this menu comes and goes with the mini player.
	let playerLoop = $state(untrack(() => playerElement.loop));
	let settingsOpen = $state(false);
	let settingsButton: HTMLButtonElement | undefined = $state();

	function onSettingsClick(e: MouseEvent) {
		if ((e.target as HTMLElement).closest('menu')) return;
		settingsOpen = !settingsOpen;
		if (settingsOpen) playerLoop = playerElement.loop;
		if (!settingsOpen) {
			settingsButton?.blur();
		}
	}

	function onSettingsBlur() {
		settingsOpen = false;
	}

	function filterUniqueAudioTracks(tracks: shaka.extern.AudioTrack[]): shaka.extern.AudioTrack[] {
		const uniqueTracks: shaka.extern.AudioTrack[] = [];
		const seen = new SvelteSet<string>();

		for (const track of tracks) {
			const identifier = `${track.language}-${track.label || 'No Label'}`;
			if (!seen.has(identifier)) {
				seen.add(identifier);
				uniqueTracks.push(track);
			}
		}

		return uniqueTracks;
	}

	function trackName(track: shaka.extern.AudioTrack): string {
		if (track.language === 'und') return track.label ?? '';
		const fallback = ISO6391.getName(track.language) || track.language;
		return audioName(track.language, track.label, $locale, fallback, $_);
	}
</script>

<button
	bind:this={settingsButton}
	class="surface-container-highest"
	aria-label={$_('layout.settings')}
	onclick={onSettingsClick}
	onblur={onSettingsBlur}
>
	<i>settings</i>
	<menu class="no-wrap mobile player-settings">
		{#if playerSettings !== 'root'}
			<li role="presentation" onclick={() => (playerSettings = 'root')}>
				<i>arrow_back</i>
				{$_('player.controls.back')}
			</li>
		{/if}
		{#if playerSettings === 'root'}
			<li
				role="presentation"
				class:selected={audioOnly}
				onclick={() => onAudioOnlyChange(!audioOnly)}
			>
				<nav class="no-wrap" style="width: 100%;">
					<i>headphones</i>{$_('player.audioOnly')}
					<div class="max"></div>
					<span class="chip"
						>{audioOnly ? $_('player.controls.on') : $_('player.controls.off')}</span
					>
				</nav>
			</li>
			<li role="presentation" onclick={() => (playerSettings = 'quality')}>
				<nav class="no-wrap" style="width: 100%;">
					<i>high_quality</i>
					{$_('player.controls.quality')}

					<div class="max"></div>

					<span class="chip">
						{#if playerCurrentVideoTrack}
							{playerCurrentVideoTrack.height}p
						{:else}
							{$_('player.controls.auto')}
						{/if}
					</span>
				</nav>
			</li>
			<li role="presentation" onclick={() => (playerSettings = 'speed')}>
				<nav class="no-wrap" style="width: 100%;">
					<i>speed</i>
					{$_('player.controls.playbackSpeed')}

					<div class="max"></div>

					<span class="chip">
						{playerElement?.playbackRate}x
					</span>
				</nav>
			</li>
			{#if playerCurrentAudioTrack && playerCurrentAudioTrack.label !== null}
				<li role="presentation" onclick={() => (playerSettings = 'language')}>
					<nav class="no-wrap" style="width: 100%;">
						<i>language</i>
						{$_('player.controls.language')}

						<div class="max"></div>

						<span class="chip">
							{#if playerCurrentAudioTrack}
								{trackName(playerCurrentAudioTrack)}
							{/if}
						</span>
					</nav>
				</li>
			{/if}
			<li
				role="presentation"
				class:selected={playerLoop}
				onclick={() => {
					if (playerElement) playerElement.loop = !playerLoop;
					playerLoop = !playerLoop;
				}}
			>
				<nav class="no-wrap" style="width: 100%;">
					<i>all_inclusive</i>
					{$_('player.controls.loop')}

					<div class="max"></div>

					<span class="chip">
						{playerLoop ? $_('player.controls.on') : $_('player.controls.off')}
					</span>
				</nav>
			</li>
			{#each actions as action (action.icon)}
				<li
					role="presentation"
					onclick={() => {
						settingsOpen = false;
						settingsButton?.blur();
						action.run();
					}}
				>
					<i>{action.icon}</i>
					{action.label}
				</li>
			{/each}
		{:else if playerSettings === 'quality'}
			<li
				role="presentation"
				class:selected={playerCurrentVideoTrack === undefined}
				onclick={() => {
					playerSettings = 'root';
					player.configure({ abr: true });
					playerCurrentVideoTrack = undefined;
				}}
			>
				{$_('player.controls.auto')}
			</li>
			{#each player.getVideoTracks().sort((a, b) => {
				const heightA = a.height || 0;
				const heightB = b.height || 0;
				const widthA = a.width || 0;
				const widthB = b.width || 0;
				return heightB - heightA || widthB - widthA;
			}) as track (track)}
				<li
					role="presentation"
					class:selected={playerCurrentVideoTrack?.height === track.height &&
						playerCurrentVideoTrack?.width === track.width}
					onclick={() => {
						playerSettings = 'root';
						player.selectVideoTrack(track, true);
						setActiveVideoTrack(player);
					}}
				>
					<i>high_quality</i>
					{track.height}p
				</li>
			{/each}
		{:else if playerSettings === 'speed'}
			{#each playbackRates as playbackRate (playbackRate)}
				<li
					role="presentation"
					class:selected={playerElement?.playbackRate === playbackRate}
					onclick={() => {
						playerSettings = 'root';
						if (playerElement) playerElement.playbackRate = playbackRate;
					}}
				>
					<i>speed</i>
					{playbackRate}x
				</li>
			{/each}
		{:else if playerSettings === 'language'}
			{#each filterUniqueAudioTracks(player.getAudioTracks()) as track (track)}
				<li
					role="presentation"
					class:selected={playerCurrentAudioTrack?.language === track.language &&
						playerCurrentAudioTrack?.label === track.label}
					onclick={() => {
						playerSettings = 'root';
						player.selectAudioTrack(track);
						setActiveAudioTrack(player);
					}}
				>
					<i>language</i>
					{trackName(track)}
				</li>
			{/each}
		{/if}
	</menu>
</button>
