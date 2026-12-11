<script lang="ts">
	import { onDestroy, onMount, tick, untrack } from 'svelte';
	import type shaka from 'shaka-player/dist/shaka-player.ui';
	import { _ } from '#lib/i18n/index';
	import Player from '#lib/components/player/Player.svelte';
	import {
		selectTextTrack,
		setTextTrackVisibility
	} from '#lib/components/player/ClosedCaptions.svelte';
	import type { VideoPlay } from '#lib/api/model';
	import type { ParsedDescription } from '#lib/description';
	import { isItemFiltered } from '#lib/filtering/index';
	import { loadEntirePlaylist } from '#lib/playlist';
	import { goToNextVideo, goToPreviousVideo } from '#lib/player/index';
	import { AUTOPLAY_SECONDS, shouldCountdown, startCountdown } from '#lib/player/autoplayCountdown';
	import { getWatchDetails } from '#lib/watch';
	import {
		activeCaptionTrack,
		playerAutoplayNextByDefaultStore,
		playerDefaultPlaybackSpeed,
		playerPlaylistHistory,
		videoQueueStore
	} from '#lib/store';
	import Avatar from './Avatar.svelte';
	import Icon from './Icon.svelte';
	import Status from './Status.svelte';
	import Thumb from './Thumb.svelte';
	import { clockText, toItem, type TvItem } from './items';
	import { openVideo, registerBack, registerKeys, showToast } from './nav';
	import type { TvKey } from './keys';

	let {
		videoId,
		playlistId = null,
		startTime
	}: { videoId: string; playlistId?: string | null; startTime?: number } = $props();

	type Data = { video: VideoPlay; content: ParsedDescription; playlistId: string | null };

	let data = $state<Data | undefined>();
	let status = $state<'loading' | 'ready' | 'error'>('loading');
	let playerElement: HTMLMediaElement | undefined = $state();
	let shakaPlayer: shaka.Player | undefined = $state();
	let currentTime = $state(0);
	let userManualSeeking = $state(false);
	let showControlsBound = $state(false);
	let segments = $state<never[]>([]);

	let controls = $state(false);
	let menu = $state<null | 'captions' | 'speed' | 'quality' | 'chapters'>(null);
	let paused = $state(false);
	let buffering = $state(false);
	let ending = $state<number | null>(null);
	let seekOffset = $state(0);
	let hud = $state(false);
	let upNext = $state<TvItem[]>([]);
	let duration = $state(0);

	let rootElement: HTMLElement | undefined = $state();
	let playButton: HTMLElement | undefined = $state();
	let hideTimer: ReturnType<typeof setTimeout> | undefined;
	let seekTimer: ReturnType<typeof setTimeout> | undefined;
	let hudTimer: ReturnType<typeof setTimeout> | undefined;
	let stopCountdown: (() => void) | undefined;
	let seekBase = 0;
	let held = 0;
	let loadId = 0;

	const SEEK_STEP = 10;
	const HIDE_AFTER = 5000;

	const live = $derived(!!data?.video.liveNow);
	const chapters = $derived(data?.content.timestamps ?? []);
	const total = $derived(data?.video.lengthSeconds || duration || 0);
	const position = $derived(seekOffset !== 0 ? clamp(seekBase + seekOffset) : currentTime);
	const fraction = $derived(total > 0 ? Math.min(1, Math.max(0, position / total)) : 0);
	const chapter = $derived(
		chapters.filter((entry) => entry.time <= position).slice(-1)[0] as
			| { title: string; time: number }
			| undefined
	);

	function clamp(time: number): number {
		return Math.min(Math.max(time, 0), total || time);
	}

	// ---- loading

	async function load() {
		const mine = ++loadId;
		status = 'loading';
		try {
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a local lookup, not state
			const search = new URLSearchParams();
			if (playlistId) search.set('playlist', playlistId);
			const details = await getWatchDetails(videoId, { searchParams: search }, { comments: false });
			if (mine !== loadId) return;
			data = { video: details.video, content: details.content, playlistId: details.playlistId };
			status = 'ready';
			void prepareUpNext(details.video);
		} catch {
			if (mine === loadId) status = 'error';
		}
	}

	async function prepareUpNext(video: VideoPlay) {
		const items: TvItem[] = [];
		try {
			if (playlistId) {
				const playlist = await loadEntirePlaylist(playlistId);
				const index = playlist.videos.findIndex((entry) => entry.videoId === video.videoId);
				for (const entry of playlist.videos.slice(index + 1, index + 13)) {
					const item = toItem(entry);
					if (item) items.push(item);
				}
			}
		} catch {
			// The recommendations below are the fallback.
		}
		if (items.length === 0) {
			for (const entry of video.recommendedVideos) {
				if (isItemFiltered(entry)) continue;
				const item = toItem(entry);
				if (item) items.push(item);
				if (items.length >= 12) break;
			}
		}
		upNext = items;
	}

	onMount(() => {
		void load();
		const releaseKeys = registerKeys(handleKey);
		const releaseBack = registerBack(back);
		return () => {
			releaseKeys();
			releaseBack();
		};
	});

	onDestroy(() => {
		clearTimeout(hideTimer);
		clearTimeout(seekTimer);
		clearTimeout(hudTimer);
		stopCountdown?.();
	});

	// ---- the video element

	$effect(() => {
		const element = playerElement;
		if (!element) return;
		const sync = () => {
			paused = element.paused;
			duration = Number.isFinite(element.duration) ? element.duration : 0;
		};
		const wait = () => (buffering = true);
		const go = () => {
			buffering = false;
			sync();
		};
		const begin = () => {
			if (startTime && startTime > 0) element.currentTime = startTime;
			sync();
		};
		element.addEventListener('pause', sync);
		element.addEventListener('play', sync);
		element.addEventListener('durationchange', sync);
		element.addEventListener('waiting', wait);
		element.addEventListener('playing', go);
		element.addEventListener('canplay', go);
		element.addEventListener('loadedmetadata', begin, { once: true });
		sync();
		return () => {
			element.removeEventListener('pause', sync);
			element.removeEventListener('play', sync);
			element.removeEventListener('durationchange', sync);
			element.removeEventListener('waiting', wait);
			element.removeEventListener('playing', go);
			element.removeEventListener('canplay', go);
		};
	});

	// A pause keeps the controls; playing again lets them go.
	$effect(() => {
		// Only a pause or its end is read here: showControls and armHide read the controls
		// themselves, and tracking those would put them straight back after Back hid them.
		const pinned = paused && data && !ending;
		untrack(() => (pinned ? showControls(false) : armHide()));
	});

	function togglePlay() {
		if (!playerElement) return;
		if (playerElement.paused) void playerElement.play().catch(() => {});
		else playerElement.pause();
	}

	// ---- controls

	function armHide() {
		clearTimeout(hideTimer);
		if (!controls || paused || menu || ending !== null) return;
		hideTimer = setTimeout(hideControls, HIDE_AFTER);
	}

	function showControls(focus: boolean) {
		controls = true;
		armHide();
		if (focus || !isInside(document.activeElement)) {
			void tick().then(() => {
				if (!isInside(document.activeElement) || !controlsHas(document.activeElement))
					playButton?.focus({ preventScroll: true });
			});
		}
	}

	function hideControls() {
		clearTimeout(hideTimer);
		controls = false;
		menu = null;
		(document.activeElement as HTMLElement | null)?.blur();
		rootElement?.focus({ preventScroll: true });
	}

	function isInside(element: Element | null): boolean {
		return !!element && !!rootElement && rootElement.contains(element);
	}

	function controlsHas(element: Element | null): boolean {
		return !!element && !!rootElement?.querySelector('.tv-controls')?.contains(element);
	}

	// ---- seeking

	function seekBy(direction: 1 | -1, repeat: boolean) {
		if (!playerElement || live || !total) return;
		if (seekOffset === 0) seekBase = playerElement.currentTime;
		held = repeat ? held + 1 : 0;
		// Holding the key goes faster: 10 s, then 30 s, then a minute at a time.
		const step = SEEK_STEP * (held > 12 ? 6 : held > 5 ? 3 : 1);
		seekOffset += direction * step;
		if (clamp(seekBase + seekOffset) !== seekBase + seekOffset) seekOffset = clamp(seekBase + seekOffset) - seekBase;
		hud = true;
		clearTimeout(hudTimer);
		clearTimeout(seekTimer);
		seekTimer = setTimeout(commitSeek, 700);
	}

	function commitSeek() {
		if (playerElement && seekOffset !== 0) {
			playerElement.currentTime = clamp(seekBase + seekOffset);
			currentTime = playerElement.currentTime;
		}
		seekOffset = 0;
		held = 0;
		hudTimer = setTimeout(() => (hud = false), 1200);
		armHide();
	}

	function seekTo(time: number) {
		if (!playerElement) return;
		playerElement.currentTime = time;
		currentTime = time;
		menu = null;
		showControls(true);
	}

	// ---- next and previous

	async function playNext() {
		if (!data) return;
		if ($videoQueueStore.length > 0 || playlistId) {
			await goToNextVideo(data.video, playlistId);
			return;
		}
		const next = data.video.recommendedVideos.find((entry) => !isItemFiltered(entry));
		if (next) openVideo(next.videoId);
		else showToast($_('tv.noNext'));
	}

	const canPrevious = $derived($playerPlaylistHistory.length > 1 && !!playlistId);
	const canNext = $derived(
		$videoQueueStore.length > 0 || !!playlistId || !!data?.video.recommendedVideos.length
	);

	function ended() {
		if (!data) return;
		showControls(false);
		if (
			!shouldCountdown({
				live,
				autoplayNext: $playerAutoplayNextByDefaultStore,
				inPlaylist: !!playlistId,
				queued: $videoQueueStore.length
			})
		) {
			return;
		}
		stopCountdown?.();
		stopCountdown = startCountdown(
			AUTOPLAY_SECONDS,
			(left) => (ending = left),
			() => {
				ending = null;
				void playNext();
			}
		);
	}

	function cancelCountdown() {
		stopCountdown?.();
		stopCountdown = undefined;
		ending = null;
		armHide();
	}

	const nextItem = $derived(upNext[0]);

	// ---- menus

	const trackLabel = (track: shaka.extern.VideoTrack) => {
		const width = track.width || 0;
		const height = track.height || 0;
		if (!width || !height) return width || height;
		return Math.round(Math.max(Math.min(width, height), (Math.max(width, height) * 9) / 16));
	};

	let qualities = $state<[number, shaka.extern.VideoTrack][]>([]);
	let autoQuality = $state(true);
	let activeQuality = $state(0);
	let speed = $state(1);

	function openMenu(kind: 'captions' | 'speed' | 'quality' | 'chapters') {
		if (kind === 'quality' && shakaPlayer) {
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a local lookup, not state
			const best = new Map<number, shaka.extern.VideoTrack>();
			for (const track of shakaPlayer.getVideoTracks()) {
				const label = trackLabel(track);
				const current = best.get(label);
				if (!current || track.bandwidth > current.bandwidth) best.set(label, track);
			}
			qualities = [...best.entries()].sort((a, b) => b[0] - a[0]);
			autoQuality = shakaPlayer.getConfiguration().abr.enabled;
			const active = shakaPlayer.getVideoTracks().find((track) => track.active);
			activeQuality = active ? trackLabel(active) : 0;
		}
		if (kind === 'speed' && playerElement) speed = playerElement.playbackRate;
		menu = kind;
		clearTimeout(hideTimer);
		void tick().then(() => {
			const selected = rootElement?.querySelector<HTMLElement>('.tv-menu .tv-selected');
			(selected ?? rootElement?.querySelector<HTMLElement>('.tv-menu button'))?.focus({
				preventScroll: true
			});
		});
	}

	function closeMenu() {
		menu = null;
		showControls(true);
	}

	function pickQuality(track?: shaka.extern.VideoTrack) {
		if (!shakaPlayer) return;
		if (track) {
			shakaPlayer.configure({ abr: { enabled: false } });
			shakaPlayer.selectVideoTrack(track, true);
		} else {
			shakaPlayer.configure({ abr: { enabled: true } });
		}
		closeMenu();
	}

	const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

	function pickSpeed(rate: number) {
		if (playerElement) playerElement.playbackRate = rate;
		playerDefaultPlaybackSpeed.set(rate);
		speed = rate;
		closeMenu();
	}

	function pickCaptions(url: string | null) {
		if (url === null) setTextTrackVisibility(false);
		else void selectTextTrack(url);
		closeMenu();
	}

	const qualityLabel = $derived(
		shakaPlayer
			? (() => {
					const active = shakaPlayer.getVideoTracks().find((track) => track.active);
					return active ? `${trackLabel(active)}p` : $_('player.controls.auto');
				})()
			: ''
	);
	const speedLabel = $derived(`${playerElement?.playbackRate ?? $playerDefaultPlaybackSpeed}x`);
	const captionsOn = $derived($activeCaptionTrack !== null);
	const hasCaptions = $derived(!!data && data.video.captions.length > 0 && !live);

	// ---- keys

	function errorButtons(): HTMLElement[] {
		return Array.from(rootElement?.querySelectorAll<HTMLElement>('.player-error button') ?? []);
	}

	function handleKey(event: KeyboardEvent, key: TvKey): boolean {
		if (!data) return false;

		// A playback error has its own buttons inside the player.
		const failure = errorButtons();
		if (failure.length > 0 && key !== 'back') {
			const index = failure.indexOf(document.activeElement as HTMLElement);
			if (key === 'ok' && index >= 0) {
				if (!event.repeat) failure[index].click();
				return true;
			}
			const step = key === 'right' || key === 'down' ? 1 : key === 'left' || key === 'up' ? -1 : 0;
			if (step !== 0) {
				failure[(index + step + failure.length) % failure.length].focus();
				return true;
			}
		}

		// The remote's own media keys, whatever is on screen.
		if (key === 'playpause') {
			togglePlay();
			showControls(false);
			return true;
		}
		if (key === 'play') {
			void playerElement?.play().catch(() => {});
			return true;
		}
		if (key === 'pause') {
			playerElement?.pause();
			return true;
		}
		if (key === 'forward' || key === 'rewind') {
			seekBy(key === 'forward' ? 1 : -1, event.repeat);
			return true;
		}
		if (key === 'stop') return false;

		if (ending !== null) {
			if (key === 'ok') {
				cancelCountdown();
				void playNext();
			}
			return key !== 'back';
		}

		if (menu) return false;

		if (!controls) {
			if (key === 'left' || key === 'right') {
				seekBy(key === 'right' ? 1 : -1, event.repeat);
				return true;
			}
			if (key === 'ok') {
				if (!event.repeat) togglePlay();
				showControls(true);
				return true;
			}
			if (key === 'up' || key === 'down') {
				showControls(true);
				return true;
			}
			return false;
		}

		// The controls are up: any key keeps them there a while longer.
		armHide();
		const active = document.activeElement as HTMLElement | null;
		if (active?.dataset.tvTimeline !== undefined) {
			if (key === 'left' || key === 'right') {
				seekBy(key === 'right' ? 1 : -1, event.repeat);
				return true;
			}
		}
		return false;
	}

	function back(): boolean {
		if (ending !== null) {
			cancelCountdown();
			return true;
		}
		if (menu) {
			closeMenu();
			return true;
		}
		if (controls) {
			hideControls();
			return true;
		}
		return false;
	}

	let layer: HTMLElement | undefined = $state();
	$effect(() => {
		if (status === 'ready') void tick().then(() => rootElement?.focus({ preventScroll: true }));
	});

	const timeLabel = (seconds: number) => clockText(Math.max(0, seconds)) || '0:00';
</script>

<div class="tv-watch" bind:this={rootElement} tabindex="-1" data-tv-watch>
	{#if status === 'ready' && data}
		<div class="tv-player-layer lrud-ignore" bind:this={layer}>
			{#key data.video.videoId}
				<Player
					bind:playerElement
					onShakaPlayer={(player) => (shakaPlayer = player)}
					bind:currentTime
					bind:userManualSeeking
					bind:showControls={showControlsBound}
					bind:segments
					holdControls={controls}
					isEmbed={true}
					onEnded={ended}
					{data}
				/>
			{/key}
		</div>

		{#if buffering && !paused}<div class="tv-buffering"><span class="tv-spinner"></span></div>{/if}

		<div class="tv-controls" class:tv-controls-on={controls}>
			<div class="tv-controls-top">
				<div class="tv-watch-title">{data.video.title}</div>
				<div class="tv-watch-channel">
					<Avatar label={data.video.author} size={44} />
					<span>{data.video.author}</span>
				</div>
			</div>

			<div class="tv-controls-bottom">
				{#if !live}
					<button
						class="tv-timeline"
						data-tv-timeline
						aria-label={$_('player.controls.timeline')}
						onclick={togglePlay}
					>
						<span class="tv-timeline-fill" style="width:{fraction * 100}%"></span>
						{#each chapters as entry (entry.time)}
							{#if entry.time > 0 && total > 0}
								<span class="tv-timeline-tick" style="left:{(entry.time / total) * 100}%"></span>
							{/if}
						{/each}
						<span class="tv-timeline-knob" style="left:{fraction * 100}%"></span>
					</button>
					<div class="tv-times">
						<span>{timeLabel(position)}{#if chapter}<span class="tv-chapter-name"> · {chapter.title}</span>{/if}</span>
						<span>{timeLabel(total)}</span>
					</div>
				{/if}

				<div class="tv-buttons">
					<div class="tv-buttons-side">
						{#if hasCaptions}
							<button
								class="tv-pill"
								class:tv-pill-on={captionsOn}
								aria-label={$_('player.controls.subtitles')}
								onclick={() => openMenu('captions')}
							>
								<Icon name="captions" size={40} />
							</button>
						{/if}
						<button class="tv-pill" onclick={() => openMenu('speed')}>{speedLabel}</button>
						{#if shakaPlayer && !live}
							<button class="tv-pill" onclick={() => openMenu('quality')}>{qualityLabel || $_('player.controls.quality')}</button>
						{/if}
						{#if chapters.length > 0}
							<button
								class="tv-pill"
								aria-label={$_('player.chapters')}
								onclick={() => openMenu('chapters')}
							>
								<Icon name="chapters" size={40} />
							</button>
						{/if}
					</div>
					<div class="tv-buttons-main">
						<button
							class="tv-round"
							aria-label={$_('player.controls.back')}
							disabled={!canPrevious}
							onclick={() => data && goToPreviousVideo(playlistId)}
						>
							<Icon name="previous" size={44} />
						</button>
						<button class="tv-round tv-round-text" onclick={() => seekBy(-1, false)}>&minus;10</button>
						<button
							class="tv-round tv-round-main"
							bind:this={playButton}
							aria-label={paused ? $_('player.controls.play') : $_('player.controls.pause')}
							onclick={togglePlay}
						>
							<Icon name={paused ? 'play' : 'pause'} size={72} />
						</button>
						<button class="tv-round tv-round-text" onclick={() => seekBy(1, false)}>+10</button>
						<button
							class="tv-round"
							aria-label={$_('tv.next')}
							disabled={!canNext}
							onclick={() => void playNext()}
						>
							<Icon name="next" size={44} />
						</button>
					</div>
					<div class="tv-buttons-side tv-buttons-end">
						<button
							class="tv-pill"
							onclick={() => playerAutoplayNextByDefaultStore.set(!$playerAutoplayNextByDefaultStore)}
						>
							{$playerAutoplayNextByDefaultStore ? $_('tv.autoplayOn') : $_('tv.autoplayOff')}
						</button>
					</div>
				</div>

				{#if upNext.length > 0}
					<div class="tv-upnext-title">{$_('tv.upNext')}</div>
					<div class="tv-upnext">
						<div class="tv-upnext-track">
							{#each upNext as item (item.id)}
								<button
									class="tv-card tv-card-small"
									onclick={() => openVideo(item.id, playlistId)}
								>
									<span class="tv-thumb">
										<Thumb src={item.thumb} className="tv-thumb-img" />
										{#if item.duration}<span class="tv-badge">{item.duration}</span>{/if}
										{#if item.progress > 0}<span class="tv-progress"><span style="width:{Math.round(item.progress * 100)}%"></span></span>{/if}
									</span>
									<span class="tv-card-title">{item.title}</span>
								</button>
							{/each}
						</div>
					</div>
				{/if}
			</div>
		</div>

		{#if hud && !controls}
			<div class="tv-hud">
				<div class="tv-hud-offset">{seekOffset > 0 ? '+' : seekOffset < 0 ? '−' : ''}{Math.abs(seekOffset)} s</div>
				<div class="tv-hud-bar"><span style="width:{fraction * 100}%"></span></div>
				<div class="tv-hud-time">{timeLabel(position)} / {timeLabel(total)}</div>
			</div>
		{/if}

		{#if menu}
			<div class="tv-menu" data-tv-modal>
				{#if menu === 'captions'}
					<div class="tv-menu-title">{$_('player.controls.subtitles')}</div>
					<button class="tv-menu-row" class:tv-selected={$activeCaptionTrack === null} onclick={() => pickCaptions(null)}>
						<span>{$_('player.controls.off')}</span>
						{#if $activeCaptionTrack === null}<Icon name="check" size={36} />{/if}
					</button>
					{#each data.video.captions as track (track.url)}
						<button class="tv-menu-row" class:tv-selected={$activeCaptionTrack === track.url} onclick={() => pickCaptions(track.url)}>
							<span>{track.label}</span>
							{#if $activeCaptionTrack === track.url}<Icon name="check" size={36} />{/if}
						</button>
					{/each}
				{:else if menu === 'speed'}
					<div class="tv-menu-title">{$_('player.controls.playbackSpeed')}</div>
					{#each SPEEDS as rate (rate)}
						<button class="tv-menu-row" class:tv-selected={speed === rate} onclick={() => pickSpeed(rate)}>
							<span>{rate}x</span>
							{#if speed === rate}<Icon name="check" size={36} />{/if}
						</button>
					{/each}
				{:else if menu === 'quality'}
					<div class="tv-menu-title">{$_('player.controls.quality')}</div>
					<button class="tv-menu-row" class:tv-selected={autoQuality} onclick={() => pickQuality()}>
						<span>{$_('player.controls.auto')}</span>
						{#if autoQuality}<Icon name="check" size={36} />{/if}
					</button>
					{#each qualities as [label, track] (label)}
						<button class="tv-menu-row" class:tv-selected={!autoQuality && activeQuality === label} onclick={() => pickQuality(track)}>
							<span>{label}p</span>
							{#if !autoQuality && activeQuality === label}<Icon name="check" size={36} />{/if}
						</button>
					{/each}
				{:else}
					<div class="tv-menu-title">{$_('player.chapters')}</div>
					{#each chapters as entry (entry.time)}
						<button class="tv-menu-row" class:tv-selected={chapter?.time === entry.time} onclick={() => seekTo(entry.time)}>
							<span class="tv-menu-time">{entry.timePretty}</span>
							<span>{entry.title}</span>
						</button>
					{/each}
				{/if}
			</div>
		{/if}

		{#if ending !== null && nextItem}
			<div class="tv-ending" data-tv-modal>
				<div class="tv-ending-thumb"><Thumb src={nextItem.thumb} className="tv-thumb-img" /></div>
				<div class="tv-ending-text">
					<div class="tv-muted">{$_('player.upNextIn', { count: ending })}</div>
					<div class="tv-ending-title">{nextItem.title}</div>
					<div class="tv-ending-hint">{$_('player.playNow')} · {$_('cancel')}</div>
				</div>
			</div>
		{/if}
	{:else}
		<div class="tv-watch-status">
			<Status state={status} onretry={load} />
		</div>
	{/if}
</div>
