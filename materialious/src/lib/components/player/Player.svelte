<script lang="ts">
	import { page } from '$app/state';
	import { getBestThumbnail } from '#lib/images';
	import { videoLength } from '#lib/numbers';
	import { resumeNoticeTime } from '#lib/player/resume';
	import { canApplyLatePosition, positionWaitMs, waitAtMost } from '#lib/player/latePosition';
	import { generateChapterWebVTT, type ParsedDescription } from '#lib/description';
	import { Capacitor, SystemBars, SystemBarsStyle, SystemBarType } from '@capacitor/core';
	import Mousetrap from 'mousetrap';
	import { MediaSession } from '@capgo/capacitor-media-session';
	import { AndroidPictureInPicture } from '#lib/android/plugins/androidPictureInPicture';
	import shaka from 'shaka-player/dist/shaka-player.ui';
	import { KeepAwake } from '@capgo/capacitor-keep-awake';
	import { SponsorBlock, type Category, type Segment } from 'sponsorblock-api';
	import { onDestroy, onMount, tick, untrack } from 'svelte';
	import { noteWatch } from '#lib/feed/feedActions';
	import { _ } from '#lib/i18n/index';
	import { get } from 'svelte/store';
	import { Slider } from 'melt/builders';
	import type { VideoPlay } from '#lib/api/model';
	import {
		playerAlwaysLoopStore,
		playerAudioOnlyByDefault,
		playerAndroidAutoFullscreen,
		playerAndroidRotateOnTilt,
		playerAndroidLockOrientation,
		playerAndroidPauseOnNetworkChange,
		playerAndroidAutoPip,
		playerAutoPlayStore,
		playerDefaultLanguage,
		playerDefaultPlaybackSpeed,
		playerPreferredVolumeStore,
		playerProxyVideosStore,
		playerSavePlaybackPositionStore,
		playerState,
		playerIsInWindowFullscreen,
		playerTheatreModeIsActive,
		playerYouTubeJsFallback,
		playerPreferMuxedStore,
		playerYouTubeEmbedFallback,
		sponsorBlockCategoriesStore,
		sponsorBlockDisplayToastStore,
		sponsorBlockStore,
		sponsorBlockUrlStore,
		keybindStore,
		activeCaptionTrack,
		playerMiniplayerEnabled,
		playerAutoplayNextByDefaultStore,
		videoQueueStore,
		playerPlaylistHistory,
		invidiousInstanceStore
	} from '#lib/store';
	import { setStatusBarColor } from '#lib/theme/index';
	import {
		goToNextVideo,
		goToPreviousVideo,
		playlistIsOver,
		playerDoubleTapSeek,
		restoreDefaultLanguage,
		restoreQualityPreference,
		toggleSubtitles
	} from '#lib/player/index';
	import { seekTarget } from '#lib/player/gestures';
	import { keyBelongsToPage } from '#lib/player/pageKeys';
	import { parseTimeParam } from '#lib/youtubeLink';
	import { cameBack } from '#lib/newui/scrollMemory';
	import { sleepReached } from '#lib/player/sleepTimer';
	import { AUTOPLAY_SECONDS, shouldCountdown, startCountdown } from '#lib/player/autoplayCountdown';
	import { isItemFiltered } from '#lib/filtering/index';
	import { newInterfaceActive } from '#lib/newui/state';
	import { effectivePlaybackSpeed } from '#lib/player/playbackSpeed';
	import {
		digitSeekTime,
		frameDuration,
		speedKeyDirection,
		stepPlaybackSpeed,
		toggleMuteVolume,
		mediaPositionState
	} from '#lib/player/shortcuts';
	import { manifestDomainInclusion } from '#lib/player/manifest';
	import type { SabrSession } from '#lib/player/sabr/index';
	import { plainRefusalAction, reportPlain } from '#lib/player/plain';
	import { describePlayerResponse, rawPlayerData } from '#lib/player/sabr/playerResponseRetry';
	import {
		isRefusedStream,
		muxedFallbackApplies,
		muxedResumeTime,
		pickMuxedStream
	} from '#lib/player/muxedFallback';
	import { getCastableSource, type CastableSource } from '#lib/player/cast';
	import {
		configureCastTickets,
		getTicketedCastableSource,
		invalidateCastTickets
	} from '#lib/player/castTickets';
	import { registerHlsTransmuxer } from '#lib/player/hls';
	import { registerSessionBearerFilter } from '#lib/player/sessionBearer';
	import { buildSessionBearer } from '#lib/api/invidious/request';
	import { getNativeProxyToken } from '#lib/nativeProxyAuth';
	import { proxiedMediaUrl } from '#lib/nativeProxyAuth.pure';
	import { pipLayout, type VideoRect } from '#lib/android/pictureInPicture';
	import {
		hasMissedStall,
		remainingStallMs,
		sabrStallElapsedMs,
		stallElapsedMs
	} from '#lib/player/stallWatchdog';
	import {
		isExpiredStreamRefusal,
		streamFailureAction,
		type StreamFailure
	} from '#lib/player/streamRecovery';
	import { corsProxyUrl } from '#lib/fetchProxy';
	import { dismissPlayerNotice, showPlayerNotice, skipOffer } from '#lib/player/playerNotice';
	import {
		SPONSOR_CATEGORY_LABEL_KEYS,
		createSkipTracker,
		mayAutoSkip,
		undoTarget
	} from '#lib/player/sponsorSkip';
	import { autoMinHeight } from '#lib/player/autoFloor';
	import {
		NUDGE_SECONDS,
		canPlayOn,
		nudgeDue,
		TV_BUFFER_BEHIND,
		TV_GAP_PADDING
	} from '#lib/player/tvStreaming';
	import { bufferedText, traceActive, traceLine } from '#lib/player/startupTrace';
	import PlayerNotice from './PlayerNotice.svelte';
	import { getPublicEnv } from '#lib/env';
	import { isAndroidTv, isMobile } from '#lib/utils';
	import { isTizenTv } from '#lib/platform';
	import { behindLiveEdge } from '#lib/player/liveEdge';
	import { guardRefusedCodecs, tvCodecOrder, tvVideoPreference } from '#lib/player/tvCodecs';
	import { getMaterialiousBackendUrl, isUnrestrictedPlatform, isYTBackend } from '#lib/backend';
	import { isOwnBackend } from '#lib/shared/index';
	import Settings, { setActiveAudioTrack, setActiveVideoTrack } from './settings/Settings.svelte';
	import CaptionSettings from './settings/CaptionSettings.svelte';
	import ChapterMenu from './ChapterMenu.svelte';
	import { nextChapterTime, previousChapterTime } from '#lib/player/chapters';
	import Airplay from './settings/Airplay.svelte';
	import Cast from './settings/Cast.svelte';
	import Pip from './settings/Pip.svelte';
	import FullscreenToggle from './settings/FullscreenToggle.svelte';
	import Timeline from './Timeline.svelte';
	import { startupMark, startupMarkOnce } from '#lib/startupTiming';
	import { openDetailsGate } from '#lib/player/detailsGate';
	import TouchControls from './TouchControls.svelte';
	import YouTubeEmbed from './YouTubeEmbed.svelte';
	import { Network, type ConnectionStatus } from '@capacitor/network';
	import { ScreenOrientation, type ScreenOrientationResult } from '@capacitor/screen-orientation';
	import { Motion } from '@capacitor/motion';
	import ClosedCaptions from './ClosedCaptions.svelte';
	import { getVideo, getVideoWatchHistoryPrefetched, updateWatchHistory } from '#lib/api/index';
	import { createPositionWrites } from '#lib/player/positionWrites';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolveWatchPath } from '#lib/paths';
	import { resolve } from '$app/paths';

	interface Props {
		data: { video: VideoPlay; content: ParsedDescription; playlistId: string | null };
		currentTime?: number;
		userManualSeeking?: boolean;
		isEmbed?: boolean;
		playerElement?: HTMLMediaElement | undefined;
		showControls?: boolean;
		// Android TV: keeps the control bar on screen while the page has focus inside it.
		holdControls?: boolean;
		playerIsPip?: boolean;
		// The Android picture-in-picture window is showing this player.
		isAndroidPictureInPicture?: boolean;
		// Lets the TV page reach the Shaka instance for its settings panel.
		onShakaPlayer?: (player: shaka.Player | undefined) => void;
		onYouTubeEmbedChange?: (active: boolean) => void;
		// Android TV: SponsorBlock segments, shared with the TV controls overlay.
		segments?: Segment[];
		// The TV interface runs the end of a video itself (its countdown and next video).
		onEnded?: () => void;
		// False where the page draws the player's notice and Skip button itself (the TV interface).
		notices?: boolean;
		// A Short: always starts from the beginning and plays in a loop.
		short?: boolean;
		// Where to start, over the saved position (a link with a time, a hand-over from the phone).
		startAt?: number;
		/** The history already has what `startAt` stands for: nothing is written until it moves. */
		startHeld?: boolean;
		// Built again over a video the viewer had paused: it waits for Play.
		startPaused?: boolean;
		// TV gets its own control overlay (TvControls) instead of the inline bar.
	}

	let {
		data,
		isEmbed = false,
		playerIsPip = false,
		isAndroidPictureInPicture = false,
		playerElement = $bindable(undefined),
		currentTime = $bindable(0),
		userManualSeeking = $bindable(false),
		showControls = $bindable(false),
		holdControls = false,
		onShakaPlayer = undefined,
		onYouTubeEmbedChange = undefined,
		segments = $bindable([]),
		onEnded = undefined,
		notices = true,
		short = false,
		startAt = undefined,
		startHeld = false,
		startPaused = false
	}: Props = $props();

	$effect(() => {
		if (playerElement) playerElement.loop = short;
	});

	// Keep a snapshot for the final save after the parent clears its player state.
	let historyVideo = untrack(() => data.video);

	let audioOnlyOverride = $state<{ videoId: string; value: boolean } | null>(null);
	let audioOnly = $derived(
		audioOnlyOverride?.videoId === data.video.videoId
			? audioOnlyOverride.value
			: $playerAudioOnlyByDefault
	);

	$effect(() => {
		const videoId = data.video.videoId;
		if (
			untrack(() => audioOnlyOverride) !== null &&
			untrack(() => audioOnlyOverride?.videoId) !== videoId
		) {
			audioOnlyOverride = null;
		}
	});

	// A video that starts from its plain streams alone gets its title and artwork
	// later: the browser's media controls follow.
	$effect(() => {
		const { title, author, videoThumbnails } = data.video;
		untrack(() => {
			if (Capacitor.getPlatform() === 'android' || !('mediaSession' in navigator)) return;
			const current = navigator.mediaSession.metadata;
			if (!current || (current.title === title && current.artist === author)) return;
			navigator.mediaSession.metadata = new MediaMetadata({
				title,
				artist: author,
				artwork: (videoThumbnails ?? []).map((thumbnail) => ({
					type: 'image/jpeg',
					sizes: `${thumbnail.width}x${thumbnail.height}`,
					src: thumbnail.url
				}))
			});
		});
	});

	let segmentManualSkip: Segment | undefined = $state();
	let watchProgressInterval: ReturnType<typeof setInterval>;
	let keepAwakeSupported = $state(false);

	async function requestKeepAwake() {
		if (!keepAwakeSupported || isAndroidPictureInPicture) return;
		try {
			await KeepAwake.keepAwake();
		} catch {
			// Continue regardless
		}
	}

	async function onVisibilityChange() {
		if (isDestroyed || document.visibilityState !== 'visible') return;
		if (playerElement && !playerElement.paused) await requestKeepAwake();
		resumeAfterSuspend();
	}

	async function releaseKeepAwake() {
		if (!keepAwakeSupported) return;
		try {
			await KeepAwake.allowSleep();
		} catch {
			// Continue regardless
		}
	}

	/**
	 * A page left in the background is frozen, and with it every timer and
	 * follow-up request: what comes back is a player that was playing when it
	 * stopped. The watchdog reads nothing while the page is hidden, so a
	 * playback that was running is watched from now on — not dated from before
	 * the freeze — and recovers only if it stays still (see checkForStall).
	 */
	function resumeAfterSuspend() {
		if (isDestroyed || embed || !playerElement || !player || document.hidden) return;
		if (pictureInPictureNeedsResync) {
			pictureInPictureNeedsResync = false;
			updateAndroidPictureInPicture();
		}
		showPlayerUI();
	}

	type PlaybackErrorSource = 'sabr' | 'invidious' | 'youtubejs' | 'youtubeEmbed' | 'unknown';

	interface PlaybackError {
		source: PlaybackErrorSource;
		code?: number;
	}

	let playbackError = $state<PlaybackError | null>(null);
	let youtubeJsFallbackAttemptedFor: string | null = null;
	let isRetryingPlayback = $state(false);
	let localFallbackInProgress = $state(false);
	let embedAttempted = false;
	// Set when the user presses Retry. The error is shown once first; only a
	// failed user retry falls back to the YouTube embed automatically.
	let userRetryPending = false;
	let embed = $state<{ startTime: number; autoplay: boolean }>();
	let embedUnload: Promise<void> | undefined;
	let embedSeek: ((seconds: number) => void) | undefined;
	let embedCurrentTime = 0;
	let embedHasProgress = false;

	let player: shaka.Player;
	let isDestroyed = false;
	let loadController: AbortController | undefined;
	let sabrAdapter: SabrSession | null = null;
	// The manifest Shaka was loaded with, kept for cast detection; the media
	// element's own src is a MediaSource once Shaka owns it.
	let loadedSource: string | undefined;
	let playerIsSABR = $state(false);
	// A cast receiver fetches the stream itself: only a manifest that does not
	// need this device's session (or the Android app's local proxy) qualifies,
	// unless the server can hand out a signed URL for it.
	const castDirectlyFetchable = () => (isOwnBackend()?.requireAuth ?? false) === false;
	const castableSource: CastableSource | null = $derived(
		getCastableSource(
			{
				source: loadedSource,
				hlsUrl: data.video.hlsUrl,
				sabr: playerIsSABR || data.video.fallbackPatch === 'youtubejs'
			},
			castDirectlyFetchable()
		)
	);
	// The same, through a signed URL, on an instance that requires auth.
	let ticketedSource: CastableSource | null = $state(null);
	let ticketedSourceVideo = '';
	let castStateListenerAdded = false;
	const castSource = $derived(ticketedSource ?? castableSource);

	function loadTicketedSource() {
		const videoId = data.video.videoId;
		// A companion manifest is not a proxy URL and carries none of this
		// device's session, so it never needs a ticket.
		if (castableSource || data.video.fallbackPatch) return;

		// What is cached may be minutes old by the time Cast is tapped.
		const thisTurn = ticketedSourceVideo !== videoId;
		if (thisTurn) {
			ticketedSourceVideo = videoId;
			ticketedSource = null;
		} else {
			invalidateCastTickets();
		}
		void mintTicketedSource(videoId);
	}

	async function mintTicketedSource(videoId: string) {
		configureCastTickets(getMaterialiousBackendUrl());
		const source = await getTicketedCastableSource({
			videoId,
			instance: $invidiousInstanceStore,
			hlsUrl: data.video.liveNow ? data.video.hlsUrl : undefined,
			manifestUrl: data.video.liveNow ? undefined : data.video.dashUrl
		});
		if (isDestroyed || ticketedSourceVideo !== videoId) return;
		// Keep the source already in use for this video: the element is
		// playing it, and a fresh one would restart the stream.
		if (source && ticketedSource) return;
		ticketedSource = source;
		if (!source || !playerElement || playerElement.src === source.url) return;

		if (!castStateListenerAdded) {
			castStateListenerAdded = true;
			playerElement.addEventListener('remoteplaybackstatechange', onCastStateChange);
		}

		// This page only plays a media file through a manifest; without one
		// the element sits on Shaka's now departed MediaSource.
		if (source.mimeType.startsWith('application/dash')) return;
		void elementSource(source.url).then((src) => {
			// A source without the proxy session would be refused, not played.
			if (!src || !playerElement || isDestroyed) return;
			playerElement.src = src;
		});
	}

	/**
	 * A URL for the media element to fetch itself, carrying the Android proxy
	 * session in its path: that request is made outside the page, so it never
	 * passes through Shaka's filter to get the header.
	 */
	async function elementSource(url: string): Promise<string | undefined> {
		if (Capacitor.getPlatform() !== 'android') return url;
		const token = await getNativeProxyToken();
		return proxiedMediaUrl(url, corsProxyUrl, true, token);
	}

	// A receiver cannot be given the MediaSource Shaka owns. Once it is
	// connected to the ticketed stream and the element still holds Shaka's
	// source, the page plays the same stream from the URL instead.
	function onCastStateChange(event: Event) {
		const remote = (event.target as HTMLMediaElement & { remote?: { state?: string } }).remote;
		if (remote?.state !== 'connected' || !ticketedSource || !playerElement) return;
		if (playerElement.src.startsWith(ticketedSource.url)) return;
		const url = ticketedSource.url;
		stopStallWatchdog();
		loadController?.abort();
		void elementSource(url).then((src) => {
			if (!src || !playerElement || isDestroyed) return;
			playerElement.src = src;
			void playerElement.play().catch(() => undefined);
		});
	}
	// Whether the viewer is watching: set by the element starting to play,
	// cleared by it pausing. A rebuild that has to unload the element must not
	// read the pause it causes (or the one a failed rebuild left behind) as the
	// viewer's, or the video would stay paused for good.
	let resumeIntent = false;
	let recoveringPlayback = false;
	let sabrSegmentActive = false;
	// Timer-clock moment the session last delivered media; zero before any.
	let sabrMediaDeliveredAt = 0;
	let playerLoadedListenerAdded = false;
	let sponsorSkipListenerAdded = false;

	const STALL_CHECK_INTERVAL_MS = 1_000;
	const IDLE_SABR_STALL_TIMEOUT_MS = 2_000;
	const STALL_TIMEOUT_MS = 12_000;
	// One attestation refresh, then up to four rebuilds of the SABR session; the
	// attempt after those reports the failure.
	const MAX_STALL_RECOVERY_ATTEMPTS = 5;
	const MAX_STREAMING_FAILURE_RETRIES = 5;

	let stallWatchdogInterval: ReturnType<typeof setInterval> | undefined;
	let stallWatchdogLastTime = 0;
	// When playback last moved, on the wall clock and on the timer clock; the
	// two only part while the page is frozen.
	let stallWatchdogWallStart = Date.now();
	let lastTimerProgress = performance.now();
	let stallRecoveryAttempts = 0;
	// Seeks tried against a stuck TV decoder since playback last moved (tvStreaming.ts).
	let decoderNudges = 0;
	// Since when the video has had all it needs to move, on the timer clock.
	let playableSince = 0;
	// The start asks for little; once the video moves, a stall is filled further before it goes on.
	let startGoal = true;
	let stallRecoveryInProgress = false;
	let lastStallRecoveryAt = 0;

	let streamingFailureRetries = 0;
	let streamingFailureRetryTimer: ReturnType<typeof setTimeout> | undefined;
	let lastStreamingFailureAt = 0;
	let streamingFailureExhausted = false;
	let sabrSessionRecoveryAttempted = false;
	// The stream's signed URLs were refused as expired: how many refusals came
	// in a row, and whether fresh player data was already fetched for them.
	let expiredStreamRefusals = 0;
	let reloadAttemptedForStream = false;
	let reloadExpiredStreamUrls = false;
	// The muxed progressive stream playing in place of a refused DASH one.
	let muxedFallbackActive = false;
	let muxedSwitchInProgress = false;
	let stallRecoveryExhausted = false;

	let androidInitialNetworkStatus: ConnectionStatus | undefined;
	let androidOriginalOrigination: ScreenOrientationResult | undefined;

	let playerContainer: HTMLElement;
	let playerCurrentPlaybackState = $state(false);
	let playerMaxKnownTime = $state(data.video.lengthSeconds);
	let liveBehind = $state(false);

	/** A live's bar ends where it can be sought to, which moves also while paused. */
	function followLiveEdge() {
		if (!data.video.liveNow || isTizenTv() || !player || !playerElement) return;
		const edge = player.seekRange().end;
		if (!Number.isFinite(edge) || edge <= 0) return;
		playerMaxKnownTime = edge;
		liveBehind = behindLiveEdge(edge, playerElement.currentTime);
	}
	onMount(() => {
		const interval = setInterval(followLiveEdge, 1000);
		return () => clearInterval(interval);
	});
	// Position a pending player.load() will start at. Until that load finishes,
	// the media element still reports 0, which recovery and history saving
	// must not mistake for the playback position.
	let pendingStartTime: number | undefined;
	let playerIsBuffering = $state(false);
	// Seconds left before the next video starts on its own; undefined when none runs.
	let autoplayLeft = $state<number | undefined>(undefined);
	let stopAutoplayCountdown: (() => void) | undefined;
	// Replay and the related videos the new interface shows when nothing plays on by itself.
	let endScreen = $state<typeof import('#lib/newui/EndScreen.svelte').default | null>(null);
	let endScreenOpen = $state(false);
	function cancelAutoplay() {
		stopAutoplayCountdown?.();
		stopAutoplayCountdown = undefined;
		autoplayLeft = undefined;
		endScreenOpen = false;
	}
	// The sleep timer ran out: what plays stops (the watch page, the mini player, a Short), and the
	// 'Up next' countdown must not start the next video.
	onDestroy(
		sleepReached.subscribe((reached) => {
			if (!reached) return;
			playerElement?.pause();
			if (autoplayLeft !== undefined) cancelAutoplay();
		})
	);
	let playerVolume = $state($playerPreferredVolumeStore);
	// The volume the M key restores.
	let volumeBeforeMute = 0;
	let playerVideoEndTimePretty: string = $state('');
	// Follows Escape and the system's own exit, which `toggleFullscreen` never hears of.
	let documentFullscreen = $state(false);
	const coarsePointerQuery =
		typeof window !== 'undefined' ? window.matchMedia?.('(pointer: coarse)') : undefined;
	let coarsePointer = $state(coarsePointerQuery?.matches ?? false);
	onMount(() => {
		const onPointerKind = () => (coarsePointer = coarsePointerQuery?.matches ?? false);
		const onFullscreen = () => (documentFullscreen = !!document.fullscreenElement);
		coarsePointerQuery?.addEventListener?.('change', onPointerKind);
		document.addEventListener('fullscreenchange', onFullscreen);
		return () => {
			coarsePointerQuery?.removeEventListener?.('change', onPointerKind);
			document.removeEventListener('fullscreenchange', onFullscreen);
		};
	});
	let playerInitalInteract = $state(true);
	let pictureInPictureListener: { remove: () => Promise<void> } | undefined;
	let pictureInPictureRatio = $state(16 / 9);
	let pictureInPictureConsumeSaved = false;
	// The page was suspended before it could say where its video is, and the
	// window fell back to the whole WebView: measure it once it is visible.
	let pictureInPictureNeedsResync = false;

	function updateAndroidPictureInPicture() {
		if (Capacitor.getPlatform() !== 'android' || isEmbed) return;
		// The page is entered frozen: what it measured while visible is what
		// the window opens onto.
		if (pictureInPictureConsumeSaved) {
			pictureInPictureConsumeSaved = false;
			return;
		}
		void syncAndroidPictureInPicture(playerIsPip);
	}

	async function syncAndroidPictureInPicture(inPipWindow: boolean) {
		const layout = pipLayout(videoRectInWebView(), window.innerWidth, window.innerHeight);
		// Outside the window the ratio is the video's own, its place wherever
		// the page puts it; inside, it is precisely what the window shows.
		const video = playerElement as HTMLVideoElement | undefined;
		const sourceRect = inPipWindow && video?.videoWidth ? layout.sourceRect : null;
		pictureInPictureRatio = video?.videoWidth
			? video.videoWidth / video.videoHeight
			: layout.aspectRatio;
		try {
			await AndroidPictureInPicture.setSourceRect({
				rect: sourceRect,
				aspectRatio: pictureInPictureRatio
			});
		} catch {
			// The window keeps the bounds it had; the next change re-sends them.
		}
	}

	/**
	 * The playing video's place in the WebView, in CSS pixels from its
	 * top-left; the geometry the window is sized and clipped by is `pipLayout`.
	 */
	function videoRectInWebView(): VideoRect | null {
		const rect = playerElement?.getBoundingClientRect();
		if (!rect) return null;
		return {
			left: rect.left + window.scrollX,
			top: rect.top + window.scrollY,
			width: rect.width,
			height: rect.height
		};
	}

	// While the app is in the window the page shows the video alone, whole and
	// unscrolled, so the rectangle the window shows is the video and nothing else.
	$effect(() => {
		const page = document.documentElement;
		const body = document.body;
		page.classList.toggle('android-pip-page', isAndroidPictureInPicture);
		body.classList.toggle('android-pip-page', isAndroidPictureInPicture);
		// The page's own scroller, the one the window reads its sliding from.
		const pageScroller = document.getElementById('main-content');
		pageScroller?.classList.toggle('android-pip-main', isAndroidPictureInPicture);
		if (isAndroidPictureInPicture) {
			pageScroller?.scrollTo(0, 0);
			requestAnimationFrame(() => updateAndroidPictureInPicture());
		}
		return () => {
			page.classList.remove('android-pip-page');
			body.classList.remove('android-pip-page');
			pageScroller?.classList.remove('android-pip-main');
		};
	});
	let networkListener: { remove: () => Promise<void> } | undefined;
	// Set while auto fullscreen is waiting for the video's dimensions.
	let pendingAutoFullscreen: (() => void) | undefined;

	const playerVolumeSlider = new Slider({
		onValueChange: (volumeToSet) => {
			if (!playerElement) return;
			showPlayerUI();
			playerElement.volume = volumeToSet;
		},
		value: () => playerVolume,
		max: 1,
		min: 0,
		step: 0.01
	});

	function saveVolumePreference() {
		if (!playerElement) return;
		playerVolume = playerElement.volume;
		playerPreferredVolumeStore.set(playerElement.volume);
	}

	function restoreVolumePreference() {
		if (!playerElement) return;
		playerElement.volume = $playerPreferredVolumeStore;
		playerVolume = playerElement.volume;
	}

	function adjustVolume(change: number) {
		if (!playerElement) {
			return;
		}

		const volume = Math.round(playerElement.volume * 100) + change;
		playerElement.volume = Math.max(0, Math.min(100, volume)) / 100;
		showPlayerUI();
		return false;
	}

	$effect(() => {
		const automaticPipEnabled = $playerAndroidAutoPip;
		if (Capacitor.getPlatform() === 'android') {
			AndroidPictureInPicture.setAutoPipEnabled({ enabled: automaticPipEnabled });
		}
	});

	$effect(() => {
		const volumeUp = $keybindStore.volumeUp;
		const volumeDown = $keybindStore.volumeDown;
		// Android TV reserves arrow keys for remote-control navigation; among Shorts they go to the next one.
		if (isAndroidTv() || short) {
			return;
		}

		Mousetrap.bind(volumeUp, (event) =>
			keyBelongsToPage(event, playerIsPip) ? undefined : adjustVolume(5)
		);
		Mousetrap.bind(volumeDown, (event) =>
			keyBelongsToPage(event, playerIsPip) ? undefined : adjustVolume(-5)
		);

		return () => Mousetrap.unbind([volumeUp, volumeDown]);
	});

	const skipTracker = createSkipTracker();
	// When the picture last started playing for this load (performance.now()); automatic skips wait for it.
	let playingSince: number | undefined;
	let skipTrackerVideoId: string | undefined;

	function seekPlayer(time: number): boolean {
		if (embed) {
			if (!embedSeek) return false;
			embedSeek(time);
		} else if (playerElement) {
			playerElement.currentTime = time;
		} else {
			return false;
		}
		return true;
	}

	function categoryName(category: string): string {
		const key = SPONSOR_CATEGORY_LABEL_KEYS[category];
		return key ? $_(key) : category;
	}

	function skipSegment(segment: Segment, automatic = false) {
		const position = embed ? embedCurrentTime : playerElement?.currentTime;
		if (position === undefined || position < segment.startTime || position > segment.endTime)
			return;
		if (!embed && playerElement && Math.round(position) >= Math.round(playerElement.duration))
			return;
		const target = skipTracker.skipTarget(segment, Date.now());
		if (target === null) {
			traceLine(
				'skips',
				`sponsor ${segment.category} ${segment.startTime}-${segment.endTime} left to play`,
				position
			);
			return;
		}
		if (!seekPlayer(target)) return;
		traceLine(
			'skips',
			`sponsor ${segment.category} ${segment.startTime.toFixed(2)}-${segment.endTime.toFixed(2)} ${automatic ? 'auto' : 'manual'} skip to ${target.toFixed(2)}`,
			position
		);
		segmentManualSkip = undefined;
		skipOffer.set(null);
		// The TV always says what it skipped: the notice carries the only Undo a remote can reach,
		// and the "disable toast" setting is a desktop choice the TV settings do not show.
		if (automatic && (isTizenTv() || !get(sponsorBlockDisplayToastStore))) {
			showPlayerNotice(
				$_('layout.sponsors.skipped', {
					category: categoryName(segment.category),
					interpolation: { escapeValue: false }
				}),
				{
					text: $_('layout.sponsors.undo'),
					run: () => {
						skipTracker.undo(segment);
						seekPlayer(undoTarget(segment));
						dismissPlayerNotice();
					}
				}
			);
		}
	}

	function checkSponsorSegment(position: number) {
		if (!$sponsorBlockStore || !$sponsorBlockCategoriesStore) return;
		const decision = skipTracker.decide(position, segments, $sponsorBlockCategoriesStore);
		if (decision.kind === 'none') {
			segmentManualSkip = undefined;
			skipOffer.set(null);
			return;
		}
		const segment = decision.segment as Segment;
		if (decision.kind === 'skip') {
			segmentManualSkip = undefined;
			skipOffer.set(null);
			// Not before the picture plays, and not in its first second unless the segment starts at 0.
			if (mayAutoSkip(segment, playingSince, performance.now())) skipSegment(segment, true);
		} else if (segmentManualSkip?.UUID !== segment.UUID) {
			segmentManualSkip = segment;
			skipOffer.set({
				id: segment.UUID,
				label: $_('layout.sponsors.skipCategory', {
					category: categoryName(segment.category),
					interpolation: { escapeValue: false }
				}),
				run: () => skipSegment(segment)
			});
		}
	}

	async function setupSponsorSkip() {
		if (!$sponsorBlockUrlStore || !$sponsorBlockCategoriesStore || !$sponsorBlockStore) return;
		const categories = Object.keys($sponsorBlockCategoriesStore) as Category[];
		if (!categories.length) return;

		const videoId = data.video.videoId;
		if (skipTrackerVideoId !== videoId) {
			skipTracker.reset();
			skipTrackerVideoId = videoId;
		}
		try {
			const sponsorBlock = new SponsorBlock('', { baseURL: $sponsorBlockUrlStore });
			const fetched = await sponsorBlock.getSegments(videoId, categories);
			if (isDestroyed || data.video.videoId !== videoId) return;
			segments = fetched;
		} catch (error) {
			console.error('Sponsorskip errored with:', error);
		}

		if (sponsorSkipListenerAdded || !playerElement) return;
		sponsorSkipListenerAdded = true;
		playerElement.addEventListener('timeupdate', () => {
			if (playerElement && !embed) checkSponsorSegment(playerElement.currentTime);
		});
	}

	// Whether anything has loaded into this player yet.
	let everLoaded = false;

	function timeFromUrl(): number | undefined {
		return parseTimeParam(page.url.searchParams.get('time') ?? page.url.searchParams.get('t'));
	}

	// A timed link to the video that plays; the first load reads the address itself. Coming back
	// to such an address is not asking for its time again.
	afterNavigate(({ type }) => {
		const time = timeFromUrl();
		if (type !== 'popstate' && time !== undefined && everLoaded && playerElement)
			playerElement.currentTime = time;
	});

	function toggleFullscreen() {
		if (Capacitor.getPlatform() === 'android' && $playerIsInWindowFullscreen) {
			playerIsInWindowFullscreen.set(false);
		} else if (document.fullscreenElement) {
			document.exitFullscreen();
		} else {
			playerContainer.requestFullscreen();
		}
	}

	function toggleInWindowFullscreen() {
		playerIsInWindowFullscreen.update((v) => !v);
	}

	function isRetryableStreamingError(error: shaka.util.Error): boolean {
		if (!error) return false;

		// Aborted operations are intentional (seek/teardown) and must not
		// trigger recovery.
		if (error.code === shaka.util.Error.Code.OPERATION_ABORTED) return false;

		// Refused signed URLs are decided together, not one by one (see
		// streamFailureAction): one retry, then fresh player data, then a message.
		if (isExpiredStreamRefusal(error)) return false;

		if (error.severity === shaka.util.Error.Severity.RECOVERABLE) return true;

		return (
			error.category === shaka.util.Error.Category.NETWORK ||
			error.code === shaka.util.Error.Code.SEGMENT_MISSING ||
			error.code === shaka.util.Error.Code.MEDIA_SOURCE_OPERATION_FAILED
		);
	}

	function currentPlaybackErrorSource(): PlaybackErrorSource {
		if (sabrAdapter) return 'sabr';
		if (data.video.fallbackPatch === 'youtubejs') return 'youtubejs';
		return 'invidious';
	}

	function playbackErrorMessage(source: PlaybackErrorSource): string {
		switch (source) {
			case 'sabr':
				return $_('player.playbackErrorSabr');
			case 'invidious':
				return $_('player.playbackErrorInvidious');
			case 'youtubejs':
				return $_('player.playbackErrorYoutubeJs');
			case 'youtubeEmbed':
				return $_('player.youtubeEmbedUnavailable');
			default:
				return $_('player.playbackErrorUnknown');
		}
	}

	/** Shaka's numeric code, the one part of a failure the overlay shows; the rest is logged. */
	function shakaCode(error: unknown): number | undefined {
		const { code, category } = (error ?? {}) as { code?: unknown; category?: unknown };
		return typeof code === 'number' && typeof category === 'number' ? code : undefined;
	}

	/**
	 * Surfaces a playback failure on the player itself so the user always sees
	 * why the video will not play and can retry instead of the whole app
	 * crashing on an unhandled rejection.
	 */
	function reportPlaybackError(source: PlaybackErrorSource, error: unknown) {
		// A video that failed to start must not keep its page waiting for a first frame.
		openDetailsGate(data.video.videoId);
		if (isDestroyed || embed || (localFallbackInProgress && source === 'invidious')) return;
		if (source === 'sabr') {
			const detail =
				error instanceof shaka.util.Error
					? {
							code: error.code,
							category: error.category,
							// The request or the codec the failure names; no URL is logged.
							data: error.data?.filter((item: unknown) => typeof item !== 'string')
						}
					: {
							name: (error as Error | undefined)?.name,
							message: (error as Error | undefined)?.message
						};
			console.error(
				'[Player] SABR playback failed',
				detail,
				`last player response: ${describePlayerResponse(rawPlayerData(data.video.ytjs?.rawApiResponse))}`
			);
		} else {
			console.error(`[Player] ${source} playback failed:`, error);
		}

		// Stop all automatic recovery loops; the user is now in control.
		streamingFailureExhausted = true;
		stallRecoveryExhausted = true;

		if (streamingFailureRetryTimer) {
			clearTimeout(streamingFailureRetryTimer);
			streamingFailureRetryTimer = undefined;
		}

		stopStallWatchdog();

		playbackError = { source, code: shakaCode(error) };

		if (
			($playerYouTubeJsFallback || $playerYouTubeEmbedFallback) &&
			isUnrestrictedPlatform() &&
			!isYTBackend() &&
			source !== 'youtubejs' &&
			source !== 'sabr' &&
			source !== 'youtubeEmbed' &&
			!data.video.playbackUnavailable &&
			data.video.fallbackPatch !== 'youtubejs' &&
			youtubeJsFallbackAttemptedFor !== data.video.videoId
		) {
			youtubeJsFallbackAttemptedFor = data.video.videoId;
			localFallbackInProgress = true;
			void reloadVideo(undefined, true)
				.catch((error) => reportPlaybackError('youtubejs', error))
				.finally(() => {
					localFallbackInProgress = false;
				});
			return;
		}

		if (
			$playerYouTubeEmbedFallback &&
			userRetryPending &&
			!embedAttempted &&
			source !== 'youtubeEmbed'
		) {
			startEmbed();
		}
	}

	function canEmbed(): boolean {
		return /^[a-zA-Z0-9_-]{11}$/.test(data.video.videoId);
	}

	function startEmbed() {
		if (!canEmbed()) return;
		embedAttempted = true;
		userRetryPending = false;
		playbackError = null;
		const startTime = data.video.liveNow
			? 0
			: ((everLoaded ? undefined : timeFromUrl()) ?? playbackPosition());
		embedCurrentTime = startTime;
		embedHasProgress = false;
		embed = { startTime, autoplay: playerElement?.paused === false || $playerAutoPlayStore };
		onYouTubeEmbedChange?.(true);
		segmentManualSkip = undefined;
		loadController?.abort();
		sabrAdapter?.dispose();
		sabrAdapter = null;
		playerElement?.pause();
		embedUnload = player?.unload().catch(() => {});
		if (!watchProgressInterval && !data.video.liveNow) {
			watchProgressInterval = setInterval(savePlayerbackHistory, 60_000);
		}
		void setupSponsorSkip();
	}

	function handleEmbedError(code?: number) {
		pendingStartTime = embedCurrentTime;
		embed = undefined;
		onYouTubeEmbedChange?.(false);
		embedSeek = undefined;
		reportPlaybackError('youtubeEmbed', code === undefined ? undefined : String(code));
	}

	function recoverSabrSession(error: shaka.util.Error): boolean {
		if (currentPlaybackErrorSource() !== 'sabr') return false;
		if (stallRecoveryInProgress) return true;
		if (sabrSessionRecoveryAttempted) return false;

		// Segment retries reuse the current SABR URL and playback response. If
		// that session has expired, fetch fresh YouTube.js playback data once.
		sabrSessionRecoveryAttempted = true;
		streamingFailureExhausted = true;
		console.warn('[Player] Streaming retries exhausted; rebuilding the SABR session', {
			code: error.code
		});
		void reloadVideo(playbackPosition(), true);
		return true;
	}

	/**
	 * The server refuses the stream's signed URLs as expired (a video paused
	 * across its URLs' `expire`, which no retry of the same address fixes).
	 * Fetches the video's player data again for fresh URLs, once per stream,
	 * and resumes where the video was; the next refusal is reported instead.
	 */
	function recoverExpiredStreamUrls(failure: StreamFailure): boolean {
		if (reloadAttemptedForStream) return false;
		reloadAttemptedForStream = true;
		reloadExpiredStreamUrls = true;
		streamingFailureRetries = 0;
		// The URLs, not the session, are dead: a pending retry of them is moot.
		if (streamingFailureRetryTimer) {
			clearTimeout(streamingFailureRetryTimer);
			streamingFailureRetryTimer = undefined;
		}
		console.warn('[Player] The stream URLs were refused as expired; fetching fresh player data', {
			status: failure.status,
			reason: failure.reason
		});
		void reloadVideo(playbackPosition()).catch((error) =>
			reportPlaybackError(currentPlaybackErrorSource(), error)
		);
		return true;
	}

	function scheduleStreamingRetry(error: shaka.util.Error) {
		if (isDestroyed || embed || error?.code === shaka.util.Error.Code.OPERATION_ABORTED) return;
		if (sabrAdapter) console.warn('[Player] SABR streaming request failed', { code: error.code });
		else console.error('Streaming failure:', error);

		if (data.video.plain && isRefusedStream(error)) {
			void fallBackFromPlain();
			return;
		}

		// A refused DASH stream is not a transient failure: play the muxed
		// stream instead of retrying URLs that answer 403 for ever.
		if ($playerPreferMuxedStore && !sabrAdapter && isRefusedStream(error)) {
			void switchToMuxed(playbackPosition());
			return;
		}

		// Once we have handed control back to the user, do not stack up more
		// retries/toasts until the stream is reloaded.
		if (streamingFailureExhausted) return;

		if (isExpiredStreamRefusal(error)) {
			expiredStreamRefusals++;
			const action = streamFailureAction(error, {
				expiredRefusals: expiredStreamRefusals - 1,
				reloadAttempted: reloadAttemptedForStream
			});
			if (action === 'refresh' && recoverExpiredStreamUrls(error)) return;
			if (action === 'give-up') {
				// Fresh URLs were refused as well: say so instead of loading forever.
				const failure = error as StreamFailure;
				console.error('[Player] Fresh stream URLs were refused too', {
					status: failure.status,
					reason: failure.reason
				});
				reportPlaybackError(currentPlaybackErrorSource(), error);
				return;
			}
		}

		if (!isRetryableStreamingError(error)) {
			if (recoverSabrSession(error)) return;
			reportPlaybackError(currentPlaybackErrorSource(), error);
			return;
		}

		const now = Date.now();
		if (streamingFailureRetries > 0 && now - lastStreamingFailureAt > 30_000) {
			streamingFailureRetries = 0;
		}
		lastStreamingFailureAt = now;

		// A retry is already scheduled; let it run instead of stacking them up.
		if (streamingFailureRetryTimer) return;

		if (streamingFailureRetries >= MAX_STREAMING_FAILURE_RETRIES) {
			if (recoverSabrSession(error)) return;
			reportPlaybackError(currentPlaybackErrorSource(), error);
			return;
		}

		streamingFailureRetries++;
		const delay = Math.min(1000 * 2 ** (streamingFailureRetries - 1), 10_000);

		streamingFailureRetryTimer = setTimeout(() => {
			streamingFailureRetryTimer = undefined;
			if (isDestroyed || !player) return;

			try {
				if (!player.retryStreaming(0)) {
					if (recoverSabrSession(error)) return;
					reportPlaybackError(currentPlaybackErrorSource(), error);
				}
			} catch (retryError) {
				reportPlaybackError(currentPlaybackErrorSource(), retryError);
			}
		}, delay);
	}

	// A plain stream YouTube refuses is not retried: a refusal after playback
	// began is a cut-off, so this video goes to SABR (the backend remembers it
	// for six hours); one at the start gets a fresh player response first.
	let plainRefusals = 0;
	let plainRefusalVideo = '';
	let plainFallbackInProgress = false;

	async function fallBackFromPlain() {
		const videoId = data.video.videoId;
		if (plainFallbackInProgress || isDestroyed) return;
		if (plainRefusalVideo !== videoId) {
			plainRefusalVideo = videoId;
			plainRefusals = 0;
		}
		const position = playbackPosition();
		const action = plainRefusalAction({ playbackSeconds: position, refusalsSoFar: plainRefusals });
		plainRefusals++;
		plainFallbackInProgress = true;
		console.warn('[Player] Plain stream refused', { videoId, action, position });
		try {
			if (action === 'sabr') await reportPlain(videoId, 'cutoff');
			await reloadVideo(position);
		} catch (error) {
			reportPlaybackError(currentPlaybackErrorSource(), error);
		} finally {
			plainFallbackInProgress = false;
		}
	}

	function handlePlayerError(event: Event) {
		const error = (event as CustomEvent).detail as shaka.util.Error;
		if (
			isDestroyed ||
			embed ||
			error?.code === shaka.util.Error.Code.OPERATION_ABORTED ||
			error?.handled
		)
			return;
		if (sabrAdapter) console.warn('[Player] SABR error', { code: error.code });
		else console.error('Player error:', error);

		if (data.video.plain && isRefusedStream(error)) {
			event.preventDefault();
			void fallBackFromPlain();
			return;
		}

		if ($playerPreferMuxedStore && !sabrAdapter && isRefusedStream(error)) {
			void switchToMuxed(playbackPosition());
			event.preventDefault();
			return;
		}

		if (error?.severity !== shaka.util.Error.Severity.CRITICAL) return;
		if (isRetryableStreamingError(error)) {
			// Shaka emits this event before failureCallback. In particular, token
			// request-filter failures are marked CRITICAL even when retryable.
			scheduleStreamingRetry(error);
			event.preventDefault();
			return;
		}
		reportPlaybackError(currentPlaybackErrorSource(), error);
	}

	/** Forgets the current progress: the next check starts its stall clock afresh. */
	function markStallWatchdogProgress() {
		stallWatchdogWallStart = Date.now();
		lastTimerProgress = performance.now();
	}

	const startsByItself = () => $playerAutoPlayStore && !get(sleepReached) && !startPaused;

	/**
	 * Plays once the video is loaded, if it is set to autoplay.
	 *
	 * Called after every successful load — the first one, a resume, the muxed
	 * fallback — not once per player: a listener registered once played the
	 * first load only, and a video that had to be reloaded (a refused stream
	 * resumed on another one) stayed paused until Play was pressed.
	 */
	function startOnLoad(): void {
		if (!startsByItself()) return;
		const element = playerElement;
		if (!element) return;
		void element.play().catch((error: unknown) => {
			// A browser may refuse to start sound without a gesture: the video
			// stays paused, with its own Play button, and the reason is logged.
			// It is never muted to work around that.
			const name = error instanceof Error ? error.name : '';
			console.warn(
				name === 'NotAllowedError'
					? '[Player] Autoplay was blocked until a click on the page'
					: '[Player] Play after load failed',
				name === 'NotAllowedError' ? undefined : error
			);
		});
	}

	/**
	 * Plays the muxed progressive stream (itag 18) in place of the refused
	 * DASH one, resuming where the video was. Used when YouTube limits the
	 * adaptive streams the instance serves (a 403 past about a minute).
	 */
	async function switchToMuxed(resumeAt: number): Promise<boolean> {
		if (muxedSwitchInProgress || muxedFallbackActive) return false;
		const stream = pickMuxedStream(data.video.formatStreams, loadedSource);
		if (
			!player ||
			!playerElement ||
			!muxedFallbackApplies({
				stream,
				currentUrl: loadedSource,
				liveNow: data.video.liveNow,
				audioOnly,
				alreadyFellBack: muxedFallbackActive
			})
		)
			return false;

		muxedSwitchInProgress = true;
		const videoId = data.video.videoId;
		const wasPlaying = !playerElement.paused;
		const speed = everLoaded ? lastSpeed : startSpeed();
		console.warn('[Player] DASH stream refused; playing the muxed stream instead', {
			itag: stream!.itag,
			at: resumeAt
		});
		try {
			stopStallWatchdog();
			loadController?.abort();
			sabrAdapter?.dispose();
			sabrAdapter = null;
			playerIsSABR = false;
			if (streamingFailureRetryTimer) {
				clearTimeout(streamingFailureRetryTimer);
				streamingFailureRetryTimer = undefined;
			}
			// A media file the player loads as a plain stream: no DASH segments,
			// no SABR session, and it resumes where the video was.
			streamingFailureExhausted = false;
			muxedFallbackActive = true;
			playbackError = null;
			const start = muxedResumeTime(resumeAt);
			recoveringPlayback = true;
			await player.load(stream!.url, start);
			if (isDestroyed || data.video.videoId !== videoId) return false;
			everLoaded = true;
			setSpeed(speed);
			playerIsSABR = false;
			if ((wasPlaying && !get(sleepReached)) || startsByItself())
				playerElement?.play().catch(() => undefined);
			startStallWatchdog();
			return true;
		} catch (error) {
			console.warn('[Player] Unable to play the muxed stream', error);
			muxedFallbackActive = false;
			return false;
		} finally {
			recoveringPlayback = false;
			muxedSwitchInProgress = false;
		}
	}

	function startStallWatchdog() {
		if (isDestroyed) return;
		if (stallWatchdogInterval) clearInterval(stallWatchdogInterval);

		stallWatchdogLastTime = playerElement?.currentTime ?? 0;
		markStallWatchdogProgress();
		stallWatchdogInterval = setInterval(checkForStall, STALL_CHECK_INTERVAL_MS);
	}

	function stopStallWatchdog() {
		if (stallWatchdogInterval) clearInterval(stallWatchdogInterval);
		stallWatchdogInterval = undefined;
	}

	function checkForStall() {
		if (
			isDestroyed ||
			!player ||
			!playerElement ||
			stallRecoveryInProgress ||
			stallRecoveryExhausted ||
			streamingFailureExhausted
		)
			return;

		if (playerElement.paused || playerElement.seeking || playerElement.ended) {
			markStallWatchdogProgress();
			return;
		}

		if (document.visibilityState !== 'visible' || navigator.onLine === false) {
			markStallWatchdogProgress();
			return;
		}

		if (sabrAdapter?.isBackingOff()) {
			markStallWatchdogProgress();
			return;
		}

		const now = Date.now();
		const timerNow = performance.now();
		const currentTime = playerElement.currentTime;

		// A page that was frozen has stopped this timer but not the wall clock:
		// a stall it recorded before the freeze was never watched, and its age
		// must not end it the moment the page returns.
		if (hasMissedStall(now - stallWatchdogWallStart, timerNow - lastTimerProgress)) {
			stallWatchdogWallStart = now;
			lastTimerProgress = timerNow;
			sabrSegmentActive = false;
			sabrMediaDeliveredAt = 0;
			return;
		}

		const idleSabr =
			!!sabrAdapter &&
			(player.isBuffering() ||
				playerIsBuffering ||
				playerElement.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) &&
			!sabrSegmentActive;

		if (Math.abs(currentTime - stallWatchdogLastTime) > 0.05) {
			stallWatchdogLastTime = currentTime;
			stallWatchdogWallStart = now;
			lastTimerProgress = timerNow;
			decoderNudges = 0;
			// Not on `playing`: a TV says that with Shaka still holding the video for the start's goal.
			if (startGoal && !player.isBuffering()) {
				startGoal = false;
				player.configure({ streaming: { rebufferingGoal: REBUFFERING_GOAL } });
			}

			if (now - lastStallRecoveryAt > 10_000) {
				stallRecoveryAttempts = 0;
			}
			return;
		}

		const aheadSeconds = bufferedAhead(playerElement);
		const { readyState } = playerElement;
		if (!canPlayOn({ aheadSeconds, readyState, held: player.isBuffering() }))
			playableSince = timerNow;
		if (
			isTizenTv() &&
			nudgeDue({
				stillMs: stallElapsedMs(Math.max(lastTimerProgress, playableSince), timerNow),
				aheadSeconds,
				readyState,
				nudges: decoderNudges
			})
		) {
			decoderNudges++;
			console.warn(
				`[Player] The decoder is stuck at ${currentTime.toFixed(2)}, nudge ${decoderNudges}`
			);
			playerElement.currentTime = currentTime + NUDGE_SECONDS;
			stallWatchdogLastTime = playerElement.currentTime;
			return;
		}

		// A session still delivering media has not stalled: only playback
		// stands still, and rebuilding the session for that loses the buffer.
		// Requests are not delivery: a session the server answers with errors
		// keeps asking, and would never be rebuilt.
		const fromTimer = stallElapsedMs(lastTimerProgress, timerNow);
		const elapsed =
			sabrAdapter && !idleSabr
				? sabrStallElapsedMs(fromTimer, sabrMediaDeliveredAt, timerNow)
				: fromTimer;
		const timeout = idleSabr ? IDLE_SABR_STALL_TIMEOUT_MS : STALL_TIMEOUT_MS;
		if (remainingStallMs(timeout, elapsed) > 0) return;

		markStallWatchdogProgress();
		void recoverFromStall(idleSabr);
	}

	function bufferedAhead(element: HTMLMediaElement): number {
		for (let index = 0; index < element.buffered.length; index++) {
			if (
				element.buffered.start(index) <= element.currentTime + 0.1 &&
				element.buffered.end(index) > element.currentTime
			)
				return element.buffered.end(index) - element.currentTime;
		}
		return 0;
	}

	async function recoverFromStall(idleSabr = false) {
		if (isDestroyed || !player || !playerElement) return;
		const videoId = data.video.videoId;

		stallRecoveryInProgress = true;
		stallRecoveryAttempts++;
		lastStallRecoveryAt = Date.now();
		markStallWatchdogProgress();

		console.warn(`[Player] Playback stalled, recovery attempt ${stallRecoveryAttempts}`);

		try {
			if (!idleSabr && stallRecoveryAttempts === 1) {
				// Refresh attestation/PoToken first, then let Shaka refetch.
				await sabrAdapter?.refresh();
				if (isDestroyed || data.video.videoId !== videoId) return;
				player.retryStreaming(0);
			} else if (stallRecoveryAttempts < MAX_STALL_RECOVERY_ATTEMPTS) {
				// Shaka only retries streams with a pending error. Rebuild an idle
				// session immediately so a silent SABR stall can resume.
				await reloadVideo(playbackPosition());
			} else {
				reportPlaybackError(currentPlaybackErrorSource(), new Error('Playback stalled'));
			}
		} catch (error) {
			if (isDestroyed || data.video.videoId !== videoId) return;
			console.error('[Player] Stall recovery failed:', error);
			// Keep the next watchdog attempt available after a transient mint failure.
			if (stallRecoveryAttempts >= MAX_STALL_RECOVERY_ATTEMPTS) {
				reportPlaybackError(currentPlaybackErrorSource(), error);
			}
		} finally {
			stallRecoveryInProgress = false;
			markStallWatchdogProgress();
			stallWatchdogLastTime = playerElement?.currentTime ?? 0;
		}
	}

	// The chapters are in the description, which a video that starts from its plain
	// streams alone only gets later: the track is added when both the stream and the
	// chapters are in, whichever comes last.
	let chaptersAdded: unknown;
	let chaptersLoadable = $state(false);
	function addChapters() {
		const timestamps = data.content?.timestamps;
		if (!chaptersLoadable || !player || !timestamps?.length || chaptersAdded === timestamps) return;
		try {
			player.addChaptersTrack(
				`data:text/vtt;base64,${btoa(generateChapterWebVTT(timestamps, playerMaxKnownTime))}`,
				get(playerDefaultLanguage)
			);
			chaptersAdded = timestamps;
		} catch {
			// Continue regardless
		}
	}
	$effect(() => {
		void data.content?.timestamps;
		void chaptersLoadable;
		untrack(addChapters);
	});

	// A manifest the page built is an object URL, and always DASH. Shaka learns a manifest's type
	// by asking for its headers first; a blob address answers GET only, so that ask failed, was
	// retried after Shaka's back-off (a second and more) and only then fell back to GET.
	function pageManifestMime(url: string): string | undefined {
		return url.startsWith('blob:') ? 'application/dash+xml' : undefined;
	}

	const START_REBUFFERING_GOAL = 1;
	const REBUFFERING_GOAL = 5;

	async function loadVideo(resumeTime?: number) {
		if (isDestroyed || embed) return;
		if (data.video.playbackUnavailable) {
			reportPlaybackError('unknown', undefined);
			return;
		}
		if (!player) {
			reportPlaybackError('unknown', new Error('Browser not supported for playback'));
			return;
		}
		stopStallWatchdog();
		player.configure({ streaming: { rebufferingGoal: START_REBUFFERING_GOAL } });
		startGoal = true;
		loadController?.abort();
		const controller = new AbortController();
		loadController = controller;
		sabrSegmentActive = false;
		sabrMediaDeliveredAt = 0;
		// Keep a known resume position through SABR setup so recovery that
		// runs before player.load() finishes resumes there, not at 0.
		pendingStartTime = data.video.liveNow ? undefined : resumeTime;
		userSeekedSinceLoad = false;
		playingSince = undefined;
		lastPlayedTime = 0;
		latePositionPending = false;
		// A new stream is being loaded; discard any pending retry from the
		// previous one and give streaming failures a fresh budget.
		if (streamingFailureRetryTimer) {
			clearTimeout(streamingFailureRetryTimer);
			streamingFailureRetryTimer = undefined;
		}
		streamingFailureRetries = 0;
		lastStreamingFailureAt = 0;
		streamingFailureExhausted = false;
		expiredStreamRefusals = 0;
		reloadAttemptedForStream = reloadExpiredStreamUrls;
		reloadExpiredStreamUrls = false;

		if (sabrAdapter) {
			sabrAdapter.dispose();
			sabrAdapter = null;
		}
		muxedFallbackActive = false;

		// The wait for the saved position starts with the load, not when the load reaches
		// player.load(): whatever else comes first (the SABR session, the manifest fetch, which
		// goes through the server) then counts against the same 300 ms.
		const startTimePromise =
			resumeTime === undefined && !data.video.liveNow ? getPlaybackHistory(controller) : undefined;

		try {
			// Only a YouTube.js video has a SABR session. Its module (YouTube.js, about 170 KB over the
			// wire) is already loaded by then; any other video never fetches it.
			// A video on plain streams has no SABR session, so its chunk is not even fetched.
			const adapter =
				!data.video.ytjs || data.video.plain
					? null
					: await (
							await import('#lib/player/sabr/index')
						).injectSabr(
							data.video,
							player,
							controller.signal,
							(active) => {
								if (controller.signal.aborted) return;
								sabrSegmentActive = active;
							},
							() => {
								if (!controller.signal.aborted) sabrMediaDeliveredAt = performance.now();
							}
						);
			if (controller.signal.aborted) {
				adapter?.dispose();
				return;
			}
			sabrAdapter = adapter;
			startupMarkOnce(data.video.videoId, 'sabr-ready');
		} catch (error) {
			if (controller.signal.aborted) return;
			reportPlaybackError('sabr', error);
			return;
		}
		playerIsSABR = sabrAdapter !== null;

		setupSponsorSkip();

		if (!playerLoadedListenerAdded) {
			playerLoadedListenerAdded = true;

			player.addEventListener('loaded', () => {
				restoreQualityPreference(player);
				restoreDefaultLanguage(player);

				setActiveAudioTrack(player);
				setActiveVideoTrack(player);
				startOnLoad();
			});
		}

		// Forget the previous video's source so a stale manifest is never cast.
		loadedSource = undefined;
		chaptersLoadable = false;

		try {
			if (!data.video.liveNow) {
				if (watchProgressInterval) {
					clearInterval(watchProgressInterval);
				}
				// Auto save watch progress every minute.
				watchProgressInterval = setInterval(() => savePlayerbackHistory(), 60000);

				let dashUrl: string;

				// Due to CORs issues with redirects, hosted instances of Materialious
				// dirctly provide the companion instance
				// while clients can just use the reirect provided by Invidious' API
				if (
					data.video.fallbackPatch !== 'youtubejs' &&
					getPublicEnv('DEFAULT_COMPANION_INSTANCE')
				) {
					dashUrl = `${getPublicEnv('DEFAULT_COMPANION_INSTANCE')}/api/manifest/dash/id/${data.video.videoId}`;
				} else {
					if (!data.video.dashUrl) {
						reportPlaybackError(
							currentPlaybackErrorSource(),
							new Error('No DASH manifest was provided for this video')
						);
						return;
					}
					dashUrl = data.video.dashUrl;
				}

				if (!data.video.fallbackPatch && (!isUnrestrictedPlatform() || $playerProxyVideosStore)) {
					dashUrl += '?local=true';
				}

				if (
					(Capacitor.getPlatform() === 'android' ||
						(isOwnBackend() && Capacitor.getPlatform() === 'web')) &&
					$playerProxyVideosStore &&
					!data.video.fallbackPatch
				) {
					dashUrl = await manifestDomainInclusion(dashUrl);
					startupMarkOnce(data.video.videoId, 'manifest-fetched');
				}

				startupMarkOnce(data.video.videoId, 'load-prepared');
				const startTime = resumeTime ?? (await startTimePromise) ?? 0;
				startupMarkOnce(data.video.videoId, 'history-ready');
				if (controller.signal.aborted) return;
				pendingStartTime = startTime;
				// What the account holds is not sent back to it: another device may move it meanwhile.
				if (
					resumeTime === undefined &&
					(resumedFromHistory || (startHeld && startTime === startAt))
				)
					savePosition.holds(data.video.videoId, startTime);
				startupMark(data.video.videoId, 'player-load');
				traceLine('startup', `player.load at start position ${startTime.toFixed(2)}`);
				const startedVideoId = data.video.videoId;
				const firstFrame = () => {
					startupMarkOnce(startedVideoId, 'first-frame');
					openDetailsGate(startedVideoId);
				};
				const frameElement = playerElement as HTMLVideoElement | undefined;
				if (frameElement?.requestVideoFrameCallback)
					frameElement.requestVideoFrameCallback(firstFrame);
				// An engine without it (the TV's Chromium 69) reports the start by the media event.
				else frameElement?.addEventListener('playing', firstFrame, { once: true });
				const resumed = resumeNoticeTime(startTime, resumeTime === undefined && resumedFromHistory);
				await player.load(dashUrl, startTime, pageManifestMime(dashUrl));
				startupMark(data.video.videoId, 'manifest-loaded');
				// The page's own responses follow the first frame; a video that shows none in
				// three seconds (paused by autoplay rules, say) does not hold them back.
				const gatedVideoId = data.video.videoId;
				setTimeout(() => openDetailsGate(gatedVideoId), 3000);
				if (!controller.signal.aborted) {
					pendingStartTime = undefined;
					loadedSource = dashUrl;
					if (resumed !== undefined && !embed)
						showPlayerNotice($_('player.resumedAt', { time: videoLength(resumed) }));
				}

				chaptersAdded = undefined;
				chaptersLoadable = !controller.signal.aborted;
				addChapters();
			} else {
				if (data.video.fallbackPatch === 'youtubejs') {
					if (!data.video.dashUrl) {
						reportPlaybackError(
							'youtubejs',
							new Error('No DASH manifest was provided for this video')
						);
						return;
					}
					await player.load(data.video.dashUrl, undefined, pageManifestMime(data.video.dashUrl));
				} else {
					if (!data.video.hlsUrl) {
						reportPlaybackError(
							'invidious',
							new Error('No HLS manifest was provided for this live video')
						);
						return;
					}
					// No Shaka filter guards this one: the Android proxy session
					// goes in the path.
					const hlsUrl = data.video.hlsUrl + '?local=true';
					await player.load((await elementSource(hlsUrl)) ?? hlsUrl);
					loadedSource = hlsUrl;
				}
			}
		} catch (error) {
			if (controller.signal.aborted) return;
			loadedSource = undefined;
			reportPlaybackError(currentPlaybackErrorSource(), error);
			return;
		}

		if (controller.signal.aborted) return;
		if (playerElement) {
			setSpeed(startSpeed());
		}
		everLoaded = true;

		// Playback started successfully; clear any previous error and resume
		// normal recovery behaviour.
		playbackError = null;
		userRetryPending = false;
		stallRecoveryExhausted = false;
		streamingFailureExhausted = false;
		startStallWatchdog();
	}

	async function reloadVideo(resumeTime?: number, forceYoutubeJs = false) {
		recoveringPlayback = true;
		try {
			await rebuildVideo(resumeTime, forceYoutubeJs);
		} finally {
			recoveringPlayback = false;
		}
	}

	/**
	 * Plays again after a rebuild. Shaka pauses and replays a stalled element
	 * to break the stall, and that pause cancels a play() made at the same
	 * moment, so a cancelled play is made once more.
	 */
	async function playAfterRebuild() {
		for (let attempt = 0; attempt < 3; attempt++) {
			// The sleep timer ran out meanwhile.
			if (get(sleepReached)) return;
			try {
				await playerElement?.play();
				return;
			} catch (error) {
				// Autoplay can be rejected by the browser: the video stays
				// paused with its own Play button.
				if (!(error instanceof DOMException) || error.name !== 'AbortError') return;
				await new Promise((resolve) => setTimeout(resolve, 500));
				if (isDestroyed || embed) return;
			}
		}
	}

	async function rebuildVideo(resumeTime?: number, forceYoutubeJs = false) {
		if (isDestroyed) return;
		const videoId = data.video.videoId;
		// A reload triggered by the user (or the initial fallback) should also
		// reset the stall recovery budget; an internal stall recovery must keep
		// it so that we can escalate instead of looping forever.
		if (resumeTime === undefined) {
			stallRecoveryAttempts = 0;
			stallRecoveryExhausted = false;
			sabrSessionRecoveryAttempted = false;
		}

		const targetTime = resumeTime ?? playbackPosition();
		const speed = everLoaded ? lastSpeed : undefined;
		// An internal rebuild keeps playing what the viewer was watching, even
		// when an earlier rebuild left the element paused.
		const wasPlaying =
			(resumeTime !== undefined && resumeIntent) || (playerElement ? !playerElement.paused : false);
		const source = currentPlaybackErrorSource();
		const refreshPoToken = resumeTime !== undefined && source === 'sabr';

		// A rebuild of a SABR session starts a whole new one: a new YouTube
		// session (so a new visitor), a new player response and a token minted
		// for that visitor. Nothing of the one that failed is carried over.
		if (refreshPoToken) (await import('#lib/api/youtubejs')).resetInnertube();

		try {
			const video =
				forceYoutubeJs || data.video.fallbackPatch === 'youtubejs' || !!data.video.ytjs
					? await (await import('#lib/api/youtubejs/video')).getVideoYTjs(videoId, refreshPoToken)
					: await getVideo(videoId);
			if (isDestroyed || embed || data.video.videoId !== videoId) return;
			data.video = video;
			// The previous data may be a placeholder (lengthSeconds 0) from a
			// failed page load; take the real length from the fresh response.
			if (!video.liveNow && video.lengthSeconds > 0) playerMaxKnownTime = video.lengthSeconds;
		} catch (error) {
			if (isDestroyed || data.video.videoId !== videoId) return;
			if (refreshPoToken && stallRecoveryInProgress) throw error;
			reportPlaybackError(forceYoutubeJs ? 'youtubejs' : source, error);
			return;
		}

		const resumeOnLoad =
			(refreshPoToken || (forceYoutubeJs && targetTime > 0)) && !data.video.liveNow
				? targetTime
				: undefined;
		await loadVideo(resumeOnLoad);

		if (isDestroyed || data.video.videoId !== videoId || playbackError) return;

		if (speed !== undefined) setSpeed(speed);
		if (resumeOnLoad === undefined && targetTime > 0 && playerElement) {
			playerElement.currentTime = targetTime;
		}

		if (wasPlaying) await playAfterRebuild();
	}

	async function retryPlayback(forceYoutubeJs = false) {
		if (isRetryingPlayback || localFallbackInProgress) return;

		embedAttempted = false;
		userRetryPending = true;
		youtubeJsFallbackAttemptedFor = forceYoutubeJs ? data.video.videoId : null;
		isRetryingPlayback = true;
		streamingFailureExhausted = false;
		stallRecoveryExhausted = false;

		try {
			await embedUnload;
			await reloadVideo(undefined, forceYoutubeJs);
		} catch (error) {
			reportPlaybackError(currentPlaybackErrorSource(), error);
		} finally {
			isRetryingPlayback = false;
		}
	}

	function toggleVideoPlaybackStatus() {
		if (playerCurrentPlaybackState) {
			playerElement?.pause();
		} else {
			playerElement?.play();
		}
	}

	function seekToLiveEdge() {
		if (!playerElement || !data.video.liveNow) return;

		const seekable = playerElement.seekable;
		if (seekable.length === 0) return;

		const liveEdge = seekable.end(seekable.length - 1);
		if (!Number.isFinite(liveEdge)) return;

		playerElement.currentTime = liveEdge;
		currentTime = liveEdge;
	}

	let showPlayerUiTimeout: ReturnType<typeof setTimeout>;
	let controlsHiddenManually = $state(false);
	let hideControlsButton = $state<HTMLButtonElement>();
	const HIDE_CONTROLS_MOUSE_DELAY_MS = 2_000;
	let ignoreMouseUntil = 0;

	function hidePlayerUI() {
		if (showPlayerUiTimeout) clearTimeout(showPlayerUiTimeout);
		ignoreMouseUntil = performance.now() + HIDE_CONTROLS_MOUSE_DELAY_MS;
		controlsHiddenManually = true;
		showControls = false;
		playerInitalInteract = true;

		// Keep keyboard interaction in the player after its focused button disappears.
		if (playerContainer.contains(document.activeElement)) {
			playerContainer.focus({ preventScroll: true });
		}
	}

	function onPlayerMouseActivity() {
		// A finger's tap also sends mouse events: they showed the bar just before the tap itself
		// was read, which then found it shown and hid it again.
		if (touchLayout) return;
		// Let the user move the cursor away after hiding without revealing the UI again.
		if (performance.now() < ignoreMouseUntil) return;
		showPlayerUI();
	}

	function onHideControlsKey(event: KeyboardEvent) {
		// Native button activation must not also trigger a global playback shortcut.
		if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
	}

	// A short line over the video for a key press that has no control to show it.
	let hint = $state<string | null>(null);
	let hintTimer: ReturnType<typeof setTimeout> | undefined;
	function showHint(text: string) {
		hint = text;
		clearTimeout(hintTimer);
		hintTimer = setTimeout(() => (hint = null), 1200);
	}

	// Shaka holds the rate at 0 while it seeks or waits for data: this is the last speed the viewer had.
	let lastSpeed = 1;
	// A live played faster only catches up with itself and stalls.
	const startSpeed = () =>
		data.video.liveNow ? 1 : effectivePlaybackSpeed($playerDefaultPlaybackSpeed);
	function setSpeed(speed: number) {
		if (!playerElement) return;
		lastSpeed = speed;
		playerElement.playbackRate = speed;
	}
	function onSpeedKey(event: KeyboardEvent) {
		const direction = speedKeyDirection(event);
		if (direction === null || !playerElement || isAndroidTv()) return;
		const target = event.target as HTMLElement | null;
		if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
		setSpeed(stepPlaybackSpeed(lastSpeed, direction));
		showHint(`${lastSpeed}x`);
		showPlayerUI();
		event.preventDefault();
	}

	async function onPlayerKeyDown(event: KeyboardEvent) {
		onSpeedKey(event);
		if (
			event.key !== 'Tab' ||
			showControls ||
			isAndroidTv() ||
			!playerContainer?.contains(document.activeElement)
		)
			return;
		showPlayerUI();
		if (!event.shiftKey && hideControlsButton) {
			event.preventDefault();
			await tick();
			hideControlsButton.focus({ preventScroll: true });
		}
	}

	function showPlayerUI() {
		// TV: the watch page owns control visibility (D-pad pin/pause/seek state). A
		// second owner here, plus mouse enter/leave from a stationary pointer, made the
		// bar flicker.
		if (isAndroidTv()) return;

		controlsHiddenManually = false;
		showControls = true;

		if (showPlayerUiTimeout) clearTimeout(showPlayerUiTimeout);

		showPlayerUiTimeout = setTimeout(() => {
			// A paused video keeps its control bar on screen.
			if (holdControls || playerElement?.paused) return;
			// An open player menu closes with the bar: wait for it.
			if (!isAndroidTv() && playerContainer?.querySelector('button:focus > menu')) {
				showPlayerUI();
				return;
			}

			showControls = false;
			playerInitalInteract = true;
		}, 5000);
	}

	// The restyled bar, for the web player only: the TV screen and the embeds keep theirs.
	const plain = $derived($newInterfaceActive && !isEmbed && !isAndroidTv() && !audioOnly);
	// A finger gets its own arrangement, as in the YouTube app.
	const touchLayout = $derived(plain && coarsePointer && !playerIsPip);
	const fullscreen = $derived(documentFullscreen || $playerIsInWindowFullscreen);
	const hasQueue = $derived(!!data.playlistId || $videoQueueStore.length > 0);

	const touchActions = $derived([
		...(typeof document !== 'undefined' && document.pictureInPictureEnabled
			? [
					{
						icon: 'pip',
						label: $_('player.controls.pip'),
						run: () => void (playerElement as HTMLVideoElement).requestPictureInPicture()
					}
				]
			: []),
		...(Capacitor.getPlatform() !== 'android'
			? [
					{
						icon: 'fit_screen',
						label: $_('player.controls.fitScreen'),
						run: toggleInWindowFullscreen
					}
				]
			: []),
		{ icon: 'visibility_off', label: $_('player.controls.hideUI'), run: hidePlayerUI }
	]);

	// Uses the video's intrinsic size, independent of backend and player layout.
	// Assumes landscape until metadata has loaded.
	function videoOrientation(): 'landscape' | 'portrait' {
		const video = playerElement as HTMLVideoElement | undefined;
		if (!video?.videoWidth || !video?.videoHeight) return 'landscape';
		return video.videoWidth >= video.videoHeight ? 'landscape' : 'portrait';
	}

	async function lockToVideoOrientation() {
		const orientation = videoOrientation();
		const current = await ScreenOrientation.orientation();
		if (isDestroyed || (!document.fullscreenElement && !get(playerIsInWindowFullscreen))) return;
		await ScreenOrientation.lock({
			orientation: current.type.startsWith(orientation) ? current.type : `${orientation}-primary`
		});
	}

	// The player is keyed by video ID, so this runs once for each newly opened video.
	onMount(() => {
		if (
			Capacitor.getPlatform() !== 'android' ||
			isAndroidTv() ||
			isEmbed ||
			playerIsPip ||
			audioOnly ||
			!$playerAndroidAutoFullscreen
		)
			return;

		const video = playerElement as HTMLVideoElement | undefined;
		const enterFullscreen = () => {
			// Metadata can arrive after the user moved to the mini player or
			// went fullscreen manually; don't override either.
			if (isDestroyed || playerIsPip || document.fullscreenElement) return;
			playerIsInWindowFullscreen.set(true);
		};

		// Locking to the video's aspect ratio needs its dimensions, so wait for metadata.
		if (!video || !$playerAndroidLockOrientation || (video.videoWidth && video.videoHeight)) {
			enterFullscreen();
			return;
		}

		const onReady = () => {
			video.removeEventListener('loadedmetadata', onReady);
			pendingAutoFullscreen = undefined;
			enterFullscreen();
		};
		video.addEventListener('loadedmetadata', onReady);
		// The YouTube embed fallback never loads metadata into the video element.
		pendingAutoFullscreen = onReady;
		return () => {
			video.removeEventListener('loadedmetadata', onReady);
			pendingAutoFullscreen = undefined;
		};
	});

	$effect(() => {
		if (embed) pendingAutoFullscreen?.();
	});

	$effect(() => {
		if (Capacitor.getPlatform() !== 'android' || isAndroidTv() || isEmbed) return;
		const active =
			$playerAndroidRotateOnTilt && !playerIsPip && !isAndroidPictureInPicture && !audioOnly;
		if (!active) return;

		let disposed = false;
		let lastTilt:
			| 'portrait-primary'
			| 'portrait-secondary'
			| 'landscape-primary'
			| 'landscape-secondary'
			| undefined;
		let candidate: typeof lastTilt;
		let candidateSince = 0;
		let listener: Awaited<ReturnType<typeof Motion.addListener>> | undefined;
		void Motion.addListener('accel', ({ accelerationIncludingGravity: gravity }) => {
			if (disposed || !gravity || gravity.x == null || gravity.y == null || gravity.z == null)
				return;
			if (!document.fullscreenElement && !get(playerIsInWindowFullscreen)) {
				lastTilt = undefined;
				candidate = undefined;
				return;
			}
			// Ignore a flat device and require a stable tilt before switching sides.
			if (Math.abs(gravity.z) > 7) return;
			const tilt =
				Math.abs(gravity.x) > 6 && Math.abs(gravity.x) > Math.abs(gravity.y) + 2
					? gravity.x > 0
						? 'landscape-primary'
						: 'landscape-secondary'
					: Math.abs(gravity.y) > 6 && Math.abs(gravity.y) > Math.abs(gravity.x) + 2
						? gravity.y > 0
							? 'portrait-primary'
							: 'portrait-secondary'
						: undefined;
			const lockedOrientation = get(playerAndroidLockOrientation) ? videoOrientation() : undefined;
			if (!tilt || (lockedOrientation && !tilt.startsWith(lockedOrientation))) {
				candidate = undefined;
				return;
			}
			if (tilt !== candidate) {
				candidate = tilt;
				candidateSince = Date.now();
				return;
			}
			if (tilt === lastTilt || Date.now() - candidateSince < 500) return;
			lastTilt = tilt;
			void ScreenOrientation.lock({ orientation: tilt });
		})
			.then((handle) => {
				if (disposed) void handle.remove();
				else listener = handle;
			})
			.catch((error) => console.warn('[Player] Motion listener unavailable', error));
		return () => {
			disposed = true;
			void listener?.remove();
		};
	});

	$effect(() => {
		if (Capacitor.getPlatform() !== 'android' || isAndroidTv() || isEmbed) return;
		if ($playerIsInWindowFullscreen && !playerIsPip && !isAndroidPictureInPicture && !audioOnly) {
			if ($playerAndroidLockOrientation) void lockToVideoOrientation();
			void SystemBars.setStyle({ style: SystemBarsStyle.Light });
			void SystemBars.hide({ bar: SystemBarType.NavigationBar });
			void SystemBars.hide({ bar: SystemBarType.StatusBar });
			return () => {
				void setStatusBarColor();
				void ScreenOrientation.unlock();
			};
		}
	});

	async function onAndroidFullscreenChange() {
		const isFullScreen = !!document.fullscreenElement;

		if (isFullScreen) {
			// Ensure bar color is black while in fullscreen
			await SystemBars.setStyle({ style: SystemBarsStyle.Light });
			await SystemBars.hide({
				bar: SystemBarType.NavigationBar
			});
			await SystemBars.hide({
				bar: SystemBarType.StatusBar
			});
		} else {
			await setStatusBarColor();
		}

		if (!isFullScreen) {
			await ScreenOrientation.unlock();
			return;
		}
		if ($playerAndroidLockOrientation) await lockToVideoOrientation();
	}

	async function androidHandleRotate() {
		// Don't gate on adaptiveFormats: they can be empty when this runs (and for
		// manifest-only playback), which silently disabled rotation entirely.
		if (Capacitor.getPlatform() !== 'android' || isAndroidTv()) return;

		androidOriginalOrigination = await ScreenOrientation.orientation();

		// onMount is async; don't attach if the player was destroyed meanwhile.
		if (isDestroyed) return;
		document.addEventListener('fullscreenchange', onAndroidFullscreenChange);
	}

	/**
	 * The debug beacon's view of a video's first seconds: every seek (where from and where to),
	 * gap jump, stall and buffering change, with the buffered ranges. Only when something listens.
	 */
	function traceStartup(
		shakaPlayer: shaka.Player | undefined,
		element: HTMLMediaElement | undefined
	) {
		if (!element) return;
		let before = 0;
		const media = () => element.currentTime;
		element.addEventListener('timeupdate', () => {
			if (!element.seeking) before = element.currentTime;
		});
		element.addEventListener('seeking', () =>
			traceLine(
				'skips',
				`seeking from ${before.toFixed(2)} to ${element.currentTime.toFixed(2)} buffered=${bufferedText(element.buffered)}`
			)
		);
		element.addEventListener('seeked', () =>
			traceLine(
				'skips',
				`seeked at ${element.currentTime.toFixed(2)} buffered=${bufferedText(element.buffered)}`
			)
		);
		for (const name of ['loadedmetadata', 'canplay', 'playing', 'waiting', 'stalled', 'pause'])
			element.addEventListener(name, () =>
				traceLine('startup', `video ${name} buffered=${bufferedText(element.buffered)}`, media())
			);
		const rung = () => {
			const active = shakaPlayer?.getVariantTracks().find((track) => track.active);
			return active ? `${active.height}p` : 'none';
		};
		shakaPlayer?.addEventListener('gapjumped', () =>
			traceLine(
				'skips',
				`shaka gapjumped to ${element.currentTime.toFixed(2)} buffered=${bufferedText(element.buffered)}`
			)
		);
		shakaPlayer?.addEventListener('stalldetected', () =>
			traceLine('skips', `shaka stalldetected`, media())
		);
		shakaPlayer?.addEventListener('buffering', (event) =>
			traceLine(
				'startup',
				`shaka buffering=${(event as unknown as { buffering: boolean }).buffering}`,
				media()
			)
		);
		shakaPlayer?.addEventListener('variantchanged', () =>
			traceLine('startup', `variant ${rung()}`, media())
		);
		shakaPlayer?.addEventListener('loaded', () =>
			traceLine('startup', `shaka loaded rung=${rung()}`, media())
		);
	}

	onMount(async () => {
		startupMarkOnce(data.video.videoId, 'player-mounted');
		// A Tizen set decodes H.264 and VP9 in hardware and not AV1: name the order, and keep
		// AV1 out of reach, before anything asks the engine what it supports.
		let tizenCodecs: readonly string[] | undefined;
		if (isTizenTv()) {
			let stored: string | null = null;
			try {
				stored = localStorage.getItem('tvCodecOrder');
			} catch {
				/* storage unavailable: the default order */
			}
			tizenCodecs = tvCodecOrder(stored);
			guardRefusedCodecs(tizenCodecs);
		}
		shaka.polyfill.installAll();
		registerHlsTransmuxer();
		if (!shaka.Player.isBrowserSupported()) {
			reportPlaybackError('unknown', new Error('Browser not supported for playback'));
			return;
		}

		if (isTizenTv()) {
			// Shaka reads a segment through fetch's stream, a small piece at a time. On the TV's
			// engine that froze the page for 0.7 to 1.5 seconds per segment (4 MB, one every five
			// seconds of video): the remote felt dead. An XHR hands over the whole buffer in 20 ms.
			for (const scheme of ['http', 'https', 'blob'])
				shaka.net.NetworkingEngine.registerScheme(
					scheme,
					shaka.net.HttpXHRPlugin.parse,
					shaka.net.NetworkingEngine.PluginPriority.APPLICATION,
					true
				);
		}

		player = new shaka.Player();
		const tvPlayer = isAndroidTv() || isTizenTv();
		onShakaPlayer?.(player);
		// Manifests and segments of an instance behind the backend's gate carry
		// the session where the WebView has no cookie for it.
		registerSessionBearerFilter(player, buildSessionBearer);
		// Where the time between the load call and the manifest goes: the first media
		// request (the stream's index) and its answer, through the backend's proxy.
		const networking = player.getNetworkingEngine();
		networking?.registerRequestFilter((type) => {
			if (type === shaka.net.NetworkingEngine.RequestType.SEGMENT)
				startupMarkOnce(data.video.videoId, 'first-segment-request');
			else if (type === shaka.net.NetworkingEngine.RequestType.MANIFEST)
				startupMarkOnce(data.video.videoId, 'manifest-request');
		});
		networking?.registerResponseFilter((type) => {
			if (type === shaka.net.NetworkingEngine.RequestType.MANIFEST)
				startupMarkOnce(data.video.videoId, 'manifest-response');
			if (type === shaka.net.NetworkingEngine.RequestType.SEGMENT)
				startupMarkOnce(data.video.videoId, 'first-segment-response');
		});

		player.configure({
			// Codec order only: frame rates are never restricted, so 60 fps variants stay in play.
			preferredVideo: tizenCodecs ? tvVideoPreference(tizenCodecs) : undefined,
			abr: {
				enabled: true,
				restrictions: {
					// Only caps what Auto may pick; manual selection can still choose any
					// track. ABR only looks at bandwidth, so on low-RAM Android TVs it can
					// climb to a resolution the decoder/UI then can't keep up with and the
					// playback stalls. abr.restrictToScreenSize isn't enough here: it still
					// allows the first resolution covering the screen (2560x1280 for a 2:1
					// video).
					maxPixels: tvPlayer
						? Math.round(screen.width * devicePixelRatio) *
							Math.round(screen.height * devicePixelRatio)
						: Infinity
				},
				// SABR servers pace delivery by the client's reported bandwidth
				// estimate; a low anchor throttles high resolutions to ~9 Mbps even on
				// a fast wire. Anchor high on TV so high-resolution tracks can deliver.
				// Shaka's own default is 1 Mbps: on a TV that is a 144p-240p start, and a
				// server that paces by the estimate keeps it there. The browser's reported
				// downlink overrides the default too and is often a stale low number on a
				// TV's engine, so it is switched off.
				defaultBandwidthEstimate: tvPlayer ? 50_000_000 : undefined,
				useNetworkInformation: tvPlayer ? false : undefined,
				// TV decoders can't keep up with tracks above the screen size.
				restrictToScreenSize: tvPlayer
			},
			streaming: {
				failureCallback: (error: shaka.util.Error) => {
					scheduleStreamingRetry(error);
				},
				// A shorter buffer on TV so a quality change shows up in seconds, not a minute.
				bufferingGoal: tvPlayer ? 30 : 60,
				// Playback starts once this much is buffered. Five seconds meant fetching a
				// second segment of both streams before the first frame; one second starts on the
				// first. The usual goal is restored once the video plays (see 'playing').
				rebufferingGoal: START_REBUFFERING_GOAL,
				bufferBehind: isTizenTv() ? TV_BUFFER_BEHIND : 300,
				// Keep Shaka's default threshold. It controls proximity to a
				// buffered edge, not the maximum size of a gap jump.
				gapDetectionThreshold: 0.5,
				// Shaka's Tizen profile pads every gap jump by 2 s; the first buffered range starts a
				// hair after 0, so every start lost its first two seconds (see tvStreaming.ts).
				gapPadding: isTizenTv() ? TV_GAP_PADDING : undefined,
				// Let Shaka reset a stall without moving the playhead. The watchdog
				// below refreshes SABR attestation after longer stalls.
				stallEnabled: true,
				// The TV takes over a second to show the first frame after a seek: read as a stall, it
				// was paused and played again three times at every start.
				...(isTizenTv() ? { stallThreshold: 3 } : {}),
				stallSkip: 0,
				retryParameters: {
					maxAttempts: 8,
					fuzzFactor: 0.5,
					timeout: 30 * 1000
				}
			}
		});

		if (playerElement) playerElement.loop = short || $playerAlwaysLoopStore;

		if ($playerState) {
			playerState.set({ ...$playerState, playerElement: playerElement });
		}

		// Change instantly to stop video from being loud for a second
		restoreVolumePreference();

		try {
			if (playerElement) await player.attach(playerElement);
			startupMarkOnce(data.video.videoId, 'shaka-attached');
		} catch (error) {
			reportPlaybackError(currentPlaybackErrorSource(), error);
			return;
		}

		player?.addEventListener('error', handlePlayerError);
		if (traceActive()) traceStartup(player, playerElement);
		if (tvPlayer) {
			// Auto never settles below the screen's height (or the best track that fits the
			// screen). With a full buffer a SABR server paces delivery, the bandwidth estimate
			// collapses and Auto drops to 240p, then plays a minute of it from the buffer; and
			// a 720p start only reached 1080p after about 50 s. Manual choice stays free.
			// Set when the manifest is parsed, before the first segment is chosen: on 'loaded' alone
			// a slow first segment let a low bandwidth estimate pick 144p for the first half minute
			// (measured live). 'loaded' stays as the second chance for a manifest that changes.
			const floorAuto = () => {
				const minHeight = autoMinHeight(
					player?.getVariantTracks() ?? [],
					screen.width,
					screen.height,
					devicePixelRatio
				);
				if (minHeight > 0) player?.configure({ abr: { restrictions: { minHeight } } });
			};
			player?.addEventListener('manifestparsed', floorAuto);
			player?.addEventListener('loaded', floorAuto);
		}

		playerElement?.addEventListener('volumechange', saveVolumePreference);
		playerElement?.addEventListener('play', () => {
			resumeIntent = true;
			// A play from the lock screen or a headset sends the page no key or touch.
			sleepReached.set(false);
		});
		playerElement?.addEventListener('pause', () => {
			if (!recoveringPlayback && !playerElement?.ended) resumeIntent = false;
		});

		const { isSupported } = await KeepAwake.isSupported();
		keepAwakeSupported = isSupported;

		// onMount is async; don't attach if the player was destroyed meanwhile.
		if (!isDestroyed) document.addEventListener('visibilitychange', onVisibilityChange);

		if (Capacitor.getPlatform() === 'android' && !isAndroidTv()) {
			// The window is a window onto the page: entering and leaving it
			// means the page is about to be frozen or just came back.
			document.addEventListener('freeze', () => updateAndroidPictureInPicture());
			window.addEventListener('resize', () => updateAndroidPictureInPicture());
			if (window.visualViewport) {
				window.visualViewport.addEventListener('resize', () => updateAndroidPictureInPicture());
			}
			pictureInPictureListener = await AndroidPictureInPicture.addListener(
				'pictureInPictureModeChanged',
				({ isInPictureInPictureMode }) => {
					if (isDestroyed) return;
					isAndroidPictureInPicture = isInPictureInPictureMode;
					// Leaving the window, the page is visible and measures
					// itself. Entering it comes with the layout changes the
					// effect below acts on, and those send the video's place
					// before the page freezes.
					pictureInPictureConsumeSaved = isInPictureInPictureMode;
					if (isInPictureInPictureMode && document.hidden) pictureInPictureNeedsResync = true;
					updateAndroidPictureInPicture();
					if (!page.url.pathname.includes('/watch'))
						goto(resolve('/(app)/watch/[slug]', { slug: data.video.videoId }));
				}
			);
			// onMount is async; if the player was destroyed meanwhile, onDestroy has
			// already run, so remove the listener here instead.
			if (isDestroyed) {
				void pictureInPictureListener.remove();
				pictureInPictureListener = undefined;
				return;
			}
			await androidHandleRotate();

			androidInitialNetworkStatus = await Network.getStatus();

			networkListener = await Network.addListener('networkStatusChange', (networkStatus) => {
				if (isDestroyed) return;
				if (
					androidInitialNetworkStatus?.connectionType !== networkStatus.connectionType &&
					$playerAndroidPauseOnNetworkChange
				) {
					playerElement?.pause();
					showPlayerNotice($_('player.pauseOnNetworkChange'));
				}
			});
			if (isDestroyed) {
				void networkListener.remove();
				networkListener = undefined;
				return;
			}

			await MediaSession.setMetadata({
				title: data.video.title,
				artist: data.video.author,
				artwork: [
					{
						src: getBestThumbnail(data.video.videoThumbnails, 800, 800),
						sizes: '800x800',
						type: 'image/jpeg'
					}
				]
			});
			await MediaSession.setPlaybackState({
				playbackState: playerElement?.paused ? 'paused' : 'playing'
			});
			await MediaSession.setActionHandler({ action: 'play' }, () => playerElement?.play());
			await MediaSession.setActionHandler({ action: 'pause' }, () => playerElement?.pause());
			await MediaSession.setActionHandler({ action: 'stop' }, () => {
				if (playerElement) {
					playerElement.pause();
					playerElement.currentTime = 0;
				}
			});
			if (data.playlistId) {
				await MediaSession.setActionHandler({ action: 'nexttrack' }, () =>
					goToNextVideo(data.video, data.playlistId!, true, playerIsPip)
				);
				await MediaSession.setActionHandler({ action: 'previoustrack' }, () =>
					goToPreviousVideo(data.playlistId!, playerIsPip)
				);
			}

			playerElement?.addEventListener('play', () => {
				MediaSession.setPlaybackState({ playbackState: 'playing' });
				AndroidPictureInPicture.setPlaybackActive({ active: true });
			});

			playerElement?.addEventListener('pause', () => {
				MediaSession.setPlaybackState({ playbackState: 'paused' });
				AndroidPictureInPicture.setPlaybackActive({ active: false });
			});

			playerElement?.addEventListener('ended', () => {
				MediaSession.setPlaybackState({ playbackState: 'none' });
				AndroidPictureInPicture.setPlaybackActive({ active: false });
			});
		} else if ('mediaSession' in navigator) {
			const metadataArtwork: MediaImage[] = [];
			(data.video.videoThumbnails ?? []).forEach((thumbnail) => {
				metadataArtwork.push({
					type: 'image/jpeg',
					sizes: `${thumbnail.width}x${thumbnail.height}`,
					src: thumbnail.url
				});
			});

			navigator.mediaSession.metadata = new MediaMetadata({
				title: data.video.title,
				artist: data.video.author,
				artwork: metadataArtwork
			});

			navigator.mediaSession.setActionHandler('play', () => playerElement?.play());

			navigator.mediaSession.setActionHandler('pause', () => playerElement?.pause());

			navigator.mediaSession.setActionHandler('seekbackward', (details) => {
				if (!playerElement) return;

				playerElement.currentTime = Math.max(
					playerElement.currentTime - (details.seekOffset || 10),
					0
				);
			});

			navigator.mediaSession.setActionHandler('seekforward', (details) => {
				if (!playerElement) return;

				playerElement.currentTime = Math.min(
					playerElement.currentTime + (details.seekOffset || 10),
					playerElement.duration
				);
			});

			navigator.mediaSession.setActionHandler('seekto', (details) => {
				if (!playerElement) return;

				if (details.fastSeek && 'fastSeek' in playerElement) {
					playerElement.fastSeek(details.seekTime ?? 0);
				} else {
					playerElement.currentTime = details.seekTime ?? 0;
				}
			});

			navigator.mediaSession.setActionHandler('stop', () => {
				if (!playerElement) return;
				playerElement.pause();
				playerElement.currentTime = 0;
			});

			// The lock screen scrubber and play state, as in the YouTube app.
			const syncMediaSession = () => {
				if (!playerElement) return;
				navigator.mediaSession.playbackState = playerElement.paused ? 'paused' : 'playing';
				const state = mediaPositionState(
					playerElement.duration,
					playerElement.currentTime,
					playerElement.playbackRate
				);
				if (state) {
					try {
						navigator.mediaSession.setPositionState(state);
					} catch {
						// a browser that does not take the state keeps its own
					}
				}
			};
			for (const name of ['play', 'pause', 'seeked', 'ratechange', 'loadedmetadata']) {
				playerElement?.addEventListener(name, syncMediaSession);
			}

			if (data.playlistId) {
				navigator.mediaSession.setActionHandler('previoustrack', () => {
					goToPreviousVideo(data.playlistId, playerIsPip);
				});
			}
			navigator.mediaSession.setActionHandler('nexttrack', async () => {
				await goToNextVideo(data.video, data.playlistId, true, playerIsPip);
			});
		}

		// YouTube desktop: J and L jump ten seconds.
		if (!isAndroidTv()) {
			Mousetrap.bind('j', () => {
				if (!playerElement) return;
				playerElement.currentTime = seekTarget(
					playerElement.currentTime,
					'left',
					playerDoubleTapSeek,
					playerMaxKnownTime
				);
				showPlayerUI();
				return false;
			});

			Mousetrap.bind('l', () => {
				if (!playerElement) return;
				playerElement.currentTime = seekTarget(
					playerElement.currentTime,
					'right',
					playerDoubleTapSeek,
					playerMaxKnownTime
				);
				showPlayerUI();
				return false;
			});

			// YouTube desktop: K plays and pauses, M mutes, T is theatre mode, the
			// number keys jump to tenths of the video, Home and End to its ends and
			// < and > step the speed.
			Mousetrap.bind('k', () => {
				if (!playerElement) return;
				if (playerElement.paused) playerElement.play();
				else playerElement.pause();
				showPlayerUI();
				return false;
			});

			Mousetrap.bind('m', () => {
				if (!playerElement) return;
				const next = toggleMuteVolume(playerElement.volume, volumeBeforeMute);
				if (playerElement.volume > 0) volumeBeforeMute = playerElement.volume;
				playerElement.volume = next;
				showPlayerUI();
				return false;
			});

			// I: into the miniplayer (leave the watch page) and back out of it.
			Mousetrap.bind('i', () => {
				if (playerIsPip) {
					void goto(resolveWatchPath(data.video.videoId, data.playlistId ?? undefined));
				} else if ($playerMiniplayerEnabled) {
					if (history.length > 1) history.back();
					else void goto(resolve('/(app)'));
				}
				return false;
			});

			// Shift+N and Shift+P: next and previous video.
			Mousetrap.bind('shift+n', () => {
				void goToNextVideo(data.video, data.playlistId, true, playerIsPip);
				return false;
			});
			Mousetrap.bind('shift+p', () => {
				goToPreviousVideo(data.playlistId, playerIsPip);
				return false;
			});

			Mousetrap.bind('t', () => {
				playerTheatreModeIsActive.update((active) => !active);
				return false;
			});

			Mousetrap.bind(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'], (event) => {
				if (!playerElement || data.video.liveNow) return;
				const duration = playerMaxKnownTime || playerElement.duration;
				playerElement.currentTime = digitSeekTime(Number((event as KeyboardEvent).key), duration);
				showPlayerUI();
				return false;
			});

			Mousetrap.bind('home', (event) => {
				if (!playerElement || keyBelongsToPage(event, playerIsPip)) return;
				playerElement.currentTime = 0;
				showPlayerUI();
				return false;
			});

			Mousetrap.bind('end', (event) => {
				if (!playerElement || data.video.liveNow || keyBelongsToPage(event, playerIsPip)) return;
				const duration = playerMaxKnownTime || playerElement.duration;
				if (Number.isFinite(duration)) playerElement.currentTime = duration;
				showPlayerUI();
				return false;
			});
		}

		Mousetrap.bind($keybindStore.togglePlay, (event) => {
			if (!playerElement || keyBelongsToPage(event, playerIsPip)) return;

			if (playerElement.paused) {
				playerElement.play();
			} else {
				playerElement.pause();
			}

			showPlayerUI();

			return false;
		});

		if (!isAndroidTv()) {
			Mousetrap.bind($keybindStore.skipSponsor, () => {
				if (segmentManualSkip) {
					skipSegment(segmentManualSkip);
					showPlayerUI();
				}
			});
		}

		Mousetrap.bind($keybindStore.chapterBack, () => {
			if (!playerElement) return;
			playerElement.currentTime = previousChapterTime(
				data.content.timestamps,
				playerElement.currentTime
			);
			showPlayerUI();
			return false;
		});

		Mousetrap.bind($keybindStore.chapterForward, () => {
			if (!playerElement) return;
			const next = nextChapterTime(data.content.timestamps, playerElement.currentTime);
			if (next !== undefined) playerElement.currentTime = next;
			showPlayerUI();
			return false;
		});

		Mousetrap.bind($keybindStore.toggleSubtitles, () => {
			const wasOn = get(activeCaptionTrack) !== null;
			void toggleSubtitles();
			showHint($_(wasOn ? 'player.captionsOff' : 'player.captionsOn'));
			showPlayerUI();
			return false;
		});

		Mousetrap.bind($keybindStore.toggleFullscreen, () => {
			toggleFullscreen();
			showPlayerUI();
			return false;
		});

		Mousetrap.bind($keybindStore.speedDown, () => {
			if (!playerElement) return;
			setSpeed(Math.max(0.25, lastSpeed - 0.25));
			showPlayerUI();
			return false;
		});

		Mousetrap.bind($keybindStore.speedUp, () => {
			if (!playerElement) return;
			setSpeed(lastSpeed + 0.25);
			showPlayerUI();
			return false;
		});

		Mousetrap.bind($keybindStore.frameBack, () => {
			if (!playerElement) return;

			const currentTrack = player.getVariantTracks().find((track) => track.active);
			const frameTime = frameDuration(currentTrack?.frameRate);
			playerElement.currentTime -= frameTime;

			showPlayerUI();
		});

		Mousetrap.bind($keybindStore.frameForward, () => {
			if (!playerElement) return;

			const currentTrack = player.getVariantTracks().find((track) => track.active);
			const frameTime = frameDuration(currentTrack?.frameRate);
			playerElement.currentTime += frameTime;

			showPlayerUI();
		});

		playerElement?.addEventListener('pause', async () => {
			playerCurrentPlaybackState = false;
			playerIsBuffering = false;
			savePlayerbackHistory();
			await releaseKeepAwake();
			showPlayerUI();
		});

		playerElement?.addEventListener('ended', async () => {
			playerCurrentPlaybackState = false;
			playerIsBuffering = false;
			await releaseKeepAwake();
			if (onEnded) {
				onEnded();
				return;
			}
			// The last entry of a playlist counts down to nothing: it stops on the end screen.
			const listOver = await playlistIsOver(data.video.videoId, data.playlistId);
			// Replayed or sought back while the playlist was looked up.
			if (isDestroyed || (listOver && playerElement && !playerElement.ended)) return;
			const counting =
				!listOver &&
				!get(sleepReached) &&
				shouldCountdown({
					live: !!data.video.liveNow,
					autoplayNext: $playerAutoplayNextByDefaultStore,
					inPlaylist: !!data.playlistId,
					queued: $videoQueueStore.length
				});
			if (!counting && !isAndroidTv() && $newInterfaceActive && !import.meta.env.TIZEN_BUILD) {
				endScreen ??= (await import('#lib/newui/EndScreen.svelte')).default;
				endScreenOpen = true;
				return;
			}
			// Without an end screen a finished live stays where it is.
			if (!counting && data.video.liveNow) return;
			if (isAndroidTv() || !counting) {
				await goToNextVideo(data.video, data.playlistId, false, playerIsPip);
				return;
			}
			cancelAutoplay();
			stopAutoplayCountdown = startCountdown(
				AUTOPLAY_SECONDS,
				(left) => (autoplayLeft = left),
				() => {
					autoplayLeft = undefined;
					void goToNextVideo(data.video, data.playlistId, false, playerIsPip);
				}
			);
		});

		playerElement?.addEventListener('seeking', cancelAutoplay);
		// A jump of more than a moment is the viewer's; the player's own start-up and
		// gap seeks stay within it.
		playerElement?.addEventListener('timeupdate', () => {
			if (playerElement && !playerElement.seeking) lastPlayedTime = playerElement.currentTime;
		});
		playerElement?.addEventListener('seeking', () => {
			if (
				!lateSeekOwn &&
				playerElement &&
				Math.abs(playerElement.currentTime - lastPlayedTime) > 1.5
			)
				userSeekedSinceLoad = true;
		});

		playerElement?.addEventListener('playing', async () => {
			playingSince ??= performance.now();
			endScreenOpen = false;
			playerCurrentPlaybackState = true;
			playerIsBuffering = false;
			if (Capacitor.getPlatform() === 'android') {
				await AndroidPictureInPicture.setPlaybackActive({ active: true });
			}
			await requestKeepAwake();
		});

		playerElement?.addEventListener('waiting', () => {
			playerCurrentPlaybackState = false;
			playerIsBuffering = true;
			showPlayerUI();
		});

		playerElement?.addEventListener('durationchange', () => {
			if (!playerElement || data.video.liveNow || data.video.lengthSeconds > 0) return;
			const duration = playerElement.duration;
			if (Number.isFinite(duration) && duration > 0) playerMaxKnownTime = duration;
		});

		playerElement?.addEventListener('timeupdate', () => {
			if (!playerElement) return;

			if (!userManualSeeking) {
				currentTime = playerElement.currentTime ?? 0;
			}

			if (playerMaxKnownTime === 0 || currentTime > playerMaxKnownTime) {
				playerMaxKnownTime = Number(playerElement.currentTime);
			}
			followLiveEdge();

			// The TV interface has no end-time chip; the formatter is not worth a call per tick there.
			if (isTizenTv()) return;
			const remainingTime = playerMaxKnownTime - playerElement.currentTime;
			const videoEnds = new Date(Date.now() + remainingTime * 1000);

			playerVideoEndTimePretty = videoEnds.toLocaleTimeString([], {
				hour: '2-digit',
				minute: '2-digit'
			});
		});

		try {
			await loadVideo();
		} catch (error: unknown) {
			// loadVideo handles its own failures; this is a final safety net so an
			// unexpected rejection can never take down the whole app.
			reportPlaybackError(currentPlaybackErrorSource(), error);
		}
	});

	// Whether the last start position came from the watch history (not a link's `t`).
	let resumedFromHistory = false;

	// A saved position that missed the wait and may still be applied as a seek. Until it
	// settles, history saves are held back so a 0 never overwrites the stored progress.
	let latePositionPending = false;
	let userSeekedSinceLoad = false;
	let lateSeekOwn = false;
	let lastPlayedTime = 0;
	const POSITION_TIMED_OUT = Symbol('position-timed-out');

	async function applyLatePosition(
		history: Promise<{ progress: number } | undefined>,
		controller: AbortController
	) {
		const videoId = data.video.videoId;
		try {
			// A request that never settles must not hold history saves back for the whole video.
			const settled = await waitAtMost(history, 15_000, POSITION_TIMED_OUT);
			if (settled === POSITION_TIMED_OUT) return;
			const watchHistory = settled as Awaited<typeof history>;
			startupMarkOnce(videoId, 'history-late');
			const position = watchHistory?.progress ?? 0;
			if (
				!playerElement ||
				videoId !== data.video.videoId ||
				position >= playerMaxKnownTime - 10 ||
				!canApplyLatePosition({
					position,
					currentTime: playerElement.currentTime,
					userSeeked: userSeekedSinceLoad,
					aborted: controller.signal.aborted
				})
			)
				return;
			traceLine('skips', `late saved position ${position.toFixed(2)}`, playerElement.currentTime);
			savePosition.holds(videoId, position);
			lateSeekOwn = true;
			playerElement.currentTime = position;
			lateSeekOwn = false;
			const resumed = resumeNoticeTime(position, true);
			if (resumed !== undefined && !embed)
				showPlayerNotice($_('player.resumedAt', { time: videoLength(resumed) }));
		} catch {
			// no saved position: playback stays where it started
		} finally {
			lateSeekOwn = false;
			if (!controller.signal.aborted) latePositionPending = false;
		}
	}

	async function getPlaybackHistory(controller: AbortController): Promise<number> {
		resumedFromHistory = false;
		const urlTime = timeFromUrl();
		// Back to a video opened by a timed link: it goes on from where it was left.
		if (urlTime !== undefined && !cameBack()) return urlTime;
		if (startAt !== undefined && startAt > 0) return startAt;
		if (short || !$playerSavePlaybackPositionStore) return urlTime ?? 0;

		let toSetTime = 0;

		const pending = getVideoWatchHistoryPrefetched(data.video.videoId);
		const waited = await waitAtMost(pending, positionWaitMs(isTizenTv()), POSITION_TIMED_OUT);
		if (waited === POSITION_TIMED_OUT) {
			traceLine(
				'skips',
				`saved position missed the ${positionWaitMs(isTizenTv())} ms wait: starts at 0, may seek later`
			);
			// Start now; seek to the position if it turns up while the video has barely played.
			latePositionPending = true;
			void applyLatePosition(pending, controller);
			return 0;
		}
		const watchHistory = waited as Awaited<typeof pending>;
		if (watchHistory && watchHistory.progress < playerMaxKnownTime - 10) {
			toSetTime = watchHistory.progress;
			resumedFromHistory = true;
		}

		return toSetTime;
	}

	function playbackPosition(): number {
		if (embed) return embedCurrentTime;
		return pendingStartTime ?? playerElement?.currentTime ?? 0;
	}

	const savePosition = createPositionWrites(updateWatchHistory);

	function savePlayerbackHistory() {
		if (!isDestroyed) historyVideo = data.video;
		if (historyVideo.liveNow || !$playerSavePlaybackPositionStore) return;
		if (embed) {
			if (embedHasProgress) void savePosition(historyVideo.videoId, embedCurrentTime);
			return;
		}
		// Left before it could start: where the viewer was the last time stays.
		if (!playerElement || !everLoaded) return;
		// A load (or SABR recovery reload) has not reached its start position
		// yet; saving now would overwrite the stored progress with 0.
		if (pendingStartTime !== undefined || latePositionPending) return;

		void savePosition(historyVideo.videoId, playerElement.currentTime);
	}

	onDestroy(async () => {
		// Invalidate pending recovery before any asynchronous platform cleanup.
		isDestroyed = true;
		skipOffer.set(null);
		dismissPlayerNotice();
		if (!isEmbed) {
			noteWatch({
				authorId: data.video.authorId,
				title: data.video.title,
				keywords: data.video.keywords,
				watchedSeconds: embed ? embedCurrentTime : (playerElement?.currentTime ?? 0),
				durationSeconds: data.video.lengthSeconds
			});
		}
		cancelAutoplay();
		// Remove synchronously so later cleanup failures can't leave them attached.
		document.removeEventListener('fullscreenchange', onAndroidFullscreenChange);
		document.removeEventListener('visibilitychange', onVisibilityChange);
		pictureInPictureListener
			?.remove()
			.catch((error) => console.warn('[Player] PiP listener cleanup failed', error));
		pictureInPictureListener = undefined;
		networkListener
			?.remove()
			.catch((error) => console.warn('[Player] Network listener cleanup failed', error));
		networkListener = undefined;
		if (embed) onYouTubeEmbedChange?.(false);
		if (Capacitor.getPlatform() === 'android' && !isAndroidTv()) {
			playerIsInWindowFullscreen.set(false);
		}
		loadController?.abort();
		stopStallWatchdog();
		if (streamingFailureRetryTimer) clearTimeout(streamingFailureRetryTimer);

		try {
			savePlayerbackHistory();
		} catch {
			// Continue regardless of error
		}

		Mousetrap.unbind([
			$keybindStore.togglePlay,
			$keybindStore.toggleSubtitles,
			$keybindStore.chapterBack,
			$keybindStore.chapterForward,
			$keybindStore.toggleFullscreen,
			$keybindStore.speedDown,
			$keybindStore.speedUp,
			$keybindStore.frameBack,
			$keybindStore.frameForward
		]);

		if (!isAndroidTv()) {
			Mousetrap.unbind($keybindStore.skipSponsor);
			Mousetrap.unbind([
				'j',
				'l',
				'k',
				'm',
				'i',
				't',
				'home',
				'end',
				'<',
				'>',
				'shift+n',
				'shift+p'
			]);
			Mousetrap.unbind(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
		}

		if (watchProgressInterval) clearInterval(watchProgressInterval);
		stopStallWatchdog();
		if (streamingFailureRetryTimer) clearTimeout(streamingFailureRetryTimer);
		if (sabrAdapter) sabrAdapter.dispose();
		if (showPlayerUiTimeout) clearTimeout(showPlayerUiTimeout);

		if (player) {
			// destroy() also unloads. Start it before platform cleanup, which can fail.
			const destruction = player.destroy();
			onShakaPlayer?.(undefined);
			try {
				await destruction;
			} catch (error) {
				console.warn('[Player] Media cleanup failed', error);
			}
		}

		try {
			await releaseKeepAwake();

			if (Capacitor.getPlatform() === 'android') {
				await AndroidPictureInPicture.setPlaybackActive({ active: false });
				await setStatusBarColor();
				await MediaSession.setPlaybackState({ playbackState: 'none' });

				if (androidOriginalOrigination) await ScreenOrientation.unlock();
			}
		} catch (error) {
			console.warn('[Player] Platform cleanup failed', error);
		}
	});
</script>

{#snippet playButton()}
	<button
		class="surface-container-highest play-button"
		aria-label={playerCurrentPlaybackState
			? $_('player.controls.pause')
			: $_('player.controls.play')}
		onclick={toggleVideoPlaybackStatus}
	>
		<i aria-hidden="true">
			{#if playerCurrentPlaybackState}
				pause
			{:else}
				play_arrow
			{/if}
		</i>
	</button>
{/snippet}

{#snippet timeLabel()}
	{#if data.video.liveNow}
		<button class="time-label live" class:behind={liveBehind} onclick={seekToLiveEdge}
			>{$_('thumbnail.live')}</button
		>
	{:else}
		<p class="time-label">{videoLength(currentTime)} / {videoLength(playerMaxKnownTime)}</p>
	{/if}
{/snippet}

{#snippet chapterMenu()}
	<ChapterMenu
		timestamps={data.content.timestamps}
		{currentTime}
		onSeek={(time) => {
			if (playerElement) playerElement.currentTime = time;
			showPlayerUI();
		}}
	/>
{/snippet}

{#snippet playerMenus()}
	{#if playerElement && !playerIsPip}
		{#if !audioOnly}
			<CaptionSettings video={data.video} />
		{/if}
		{#if touchLayout}
			{@render castButtons(playerElement)}
		{/if}
		<Settings
			{player}
			{playerElement}
			{audioOnly}
			actions={touchLayout ? touchActions : []}
			onAudioOnlyChange={(value) => {
				audioOnlyOverride = { videoId: data.video.videoId, value };
			}}
		/>
		{#if !touchLayout}
			{@render castButtons(playerElement)}
		{/if}
	{/if}
{/snippet}

{#snippet castButtons(element: HTMLMediaElement)}
	<Airplay playerElement={element} />
	<Cast
		playerElement={element}
		{castSource}
		onCastRequest={loadTicketedSource}
		castMeta={() => ({
			title: data.video.title,
			subtitle: data.video.author,
			poster: getBestThumbnail(data.video.videoThumbnails, 800, 800),
			startTime: (element as HTMLMediaElement).currentTime,
			live: Boolean(data.video.liveNow)
		})}
	/>
{/snippet}

{#snippet fullscreenToggle()}
	{#if !audioOnly}
		<FullscreenToggle
			{toggleFullscreen}
			playerIsFullscreen={documentFullscreen ||
				(Capacitor.getPlatform() === 'android' && $playerIsInWindowFullscreen)}
		/>
	{/if}
{/snippet}

<svelte:window onkeydown={onPlayerKeyDown} />

<div
	id="player-container"
	class:contain-video={!isAndroidTv()}
	class:full-window={$playerIsInWindowFullscreen || isAndroidPictureInPicture}
	class:android-pip={isAndroidPictureInPicture}
	class:tv-contain-video={isAndroidTv()}
	class:audio-only={audioOnly}
	class:hide-cursor={!showControls && !audioOnly}
	class:controls-hidden-manually={controlsHiddenManually && !audioOnly}
	role="region"
	aria-label={data.video.title}
	tabindex="-1"
	onfocusin={(event) => {
		if (event.target !== playerContainer) showPlayerUI();
	}}
	onmouseenter={onPlayerMouseActivity}
	onmousemove={onPlayerMouseActivity}
	onscroll={showPlayerUI}
	onclickcapture={(event) => {
		// Using a control keeps the bar up for another while.
		if (touchLayout && (event.target as HTMLElement).closest('#player-controls')) showPlayerUI();
	}}
	onmouseleave={() => {
		if (isAndroidTv() || touchLayout) return;
		showControls = false;
		playerInitalInteract = true;
	}}
	bind:this={playerContainer}
>
	<video
		class:embedded-video-hidden={!!embed}
		class:audio-only={audioOnly}
		controls={false}
		bind:this={playerElement}
		onratechange={() => {
			// A load puts the element back to 1x: a rebuild keeps the speed there was.
			if (!recoveringPlayback && playerElement && playerElement.playbackRate > 0)
				lastSpeed = playerElement.playbackRate;
		}}
		poster={getBestThumbnail(data.video.videoThumbnails, 9999, 9999)}
	></video>
	{#if notices}<PlayerNotice raised={showControls || holdControls} />{/if}
	{#if embed}
		<YouTubeEmbed
			videoId={data.video.videoId}
			title={data.video.title}
			focusOnReady={isAndroidTv()}
			{...embed}
			onPlaybackTime={(time, seek) => {
				embedCurrentTime = time;
				embedHasProgress ||= time > 0;
				embedSeek = seek;
				checkSponsorSegment(time);
			}}
			onError={handleEmbedError}
		/>
	{:else}
		{#if hint}<div class="shortcut-hint" role="status">{hint}</div>{/if}
		<ClosedCaptions
			video={data.video}
			{playerElement}
			showControls={showControls || holdControls || short}
		/>
		{#if !playerIsPip && !audioOnly && !isAndroidPictureInPicture && !isAndroidTv() && !touchLayout}
			<div
				id="player-top-controls"
				class="hide"
				class:plain
				class:show={showControls}
				inert={!showControls}
			>
				<button
					type="button"
					class="circle surface-container-highest"
					aria-label={$_('player.controls.hideUI')}
					title={$_('player.controls.hideUI')}
					onclick={hidePlayerUI}
					onkeydown={onHideControlsKey}
					onkeyup={onHideControlsKey}
					bind:this={hideControlsButton}
				>
					<i aria-hidden="true">visibility_off</i>
				</button>
				{#if isEmbed}
					<div class="chip surface-container-highest player-title">{data.video.title}</div>
				{/if}
				<div id="mobile-time">
					<p class="chip surface-container-highest s">
						{#if data.video.liveNow}
							<span class="live" class:behind={liveBehind}>{$_('thumbnail.live')}</span>
						{:else}
							{videoLength(currentTime)} / {videoLength(playerMaxKnownTime)}
						{/if}
					</p>
					{#if playerVideoEndTimePretty}
						<p class="chip surface-container-highest">{playerVideoEndTimePretty}</p>
					{/if}
				</div>
			</div>
		{/if}
		{#if !playerIsPip && !isAndroidPictureInPicture && !audioOnly}
			<TouchControls
				{playerElement}
				{showControls}
				{showPlayerUI}
				{hidePlayerUI}
				{toggleVideoPlaybackStatus}
				{toggleFullscreen}
				bind:playerInitalInteract
				bind:playerMaxKnownTime
				bind:playerIsBuffering
			/>
		{/if}
		{#if !playerIsPip && !isAndroidPictureInPicture && !isAndroidTv()}
			<svelte:element
				this={audioOnly ? 'article' : 'div'}
				id="player-controls"
				class={[
					!touchLayout && 'hide',
					touchLayout && 'touch',
					plain && !touchLayout && 'plain',
					(showControls || audioOnly) && 'show',
					fullscreen && 'fullscreen'
				]}
				class:surface-container-low={audioOnly}
			>
				{#if audioOnly}
					<div id="mobile-time">
						<p class="chip surface-container-highest s">
							{#if data.video.liveNow}
								<span class="live" class:behind={liveBehind}>{$_('thumbnail.live')}</span>
							{:else}
								{videoLength(currentTime)} / {videoLength(playerMaxKnownTime)}
							{/if}
						</p>
						{#if playerVideoEndTimePretty}
							<p class="chip surface-container-highest">{playerVideoEndTimePretty}</p>
						{/if}
					</div>
				{/if}
				{#if touchLayout}
					<div class="chrome scrim"></div>
					<div class="chrome touch-top">
						{#if fullscreen && playerVideoEndTimePretty}
							<span class="touch-clock">{playerVideoEndTimePretty}</span>
						{/if}
						{@render playerMenus()}
					</div>
					{#if !endScreenOpen && autoplayLeft === undefined}
						<div
							class="chrome touch-center"
							class:busy={playerIsBuffering}
							class:seeking={userManualSeeking}
						>
							{#if hasQueue}
								<button
									class="skip-video"
									aria-label={$_('playlist.previous')}
									disabled={$playerPlaylistHistory.length < 2}
									onclick={() => goToPreviousVideo(data.playlistId)}
								>
									<i aria-hidden="true">skip_previous</i>
								</button>
							{/if}
							{@render playButton()}
							{#if hasQueue}
								<button
									class="skip-video"
									aria-label={$_('playlist.next')}
									onclick={() => void goToNextVideo(data.video, data.playlistId, true)}
								>
									<i aria-hidden="true">skip_next</i>
								</button>
							{/if}
						</div>
					{/if}
					<div class="chrome touch-bottom" data-controls-bar>
						{@render timeLabel()}
						{@render chapterMenu()}
						<div class="spacer"></div>
						{@render fullscreenToggle()}
					</div>
				{/if}
				<Timeline
					{playerElement}
					{currentTime}
					{showPlayerUI}
					{segments}
					{playerIsPip}
					video={data.video}
					content={data.content}
					bind:userManualSeeking
					bind:playerMaxKnownTime
				/>
				{#if !touchLayout}
					{#if !plain}
						{@render chapterMenu()}
					{/if}
					<nav>
						{#if !isAndroidTv()}
							<nav class="no-wrap">
								{@render playButton()}
								{#if !isMobile() && !playerIsPip}
									<div class="volume-control m l">
										<i aria-hidden="true">{playerVolume === 0 ? 'volume_off' : 'volume_up'}</i>
										<div class="player-slider volume" {...playerVolumeSlider.root}>
											<div class="track">
												<div class="range"></div>
												<div {...playerVolumeSlider.thumb} aria-label="Volume"></div>
											</div>
										</div>
									</div>
								{/if}
							</nav>
						{/if}

						{#if plain}
							{@render timeLabel()}
							{@render chapterMenu()}
						{/if}

						<div class="max"></div>

						<nav class="no-wrap">
							{#if !plain}
								{#if data.video.liveNow}
									<button
										class="chip m l live"
										class:behind={liveBehind}
										style="height: 100%;"
										onclick={seekToLiveEdge}
									>
										{$_('thumbnail.live')}
									</button>
								{:else}
									<p class="chip m l" style="height: 100%;">
										{videoLength(currentTime)} / {videoLength(playerMaxKnownTime)}
									</p>
								{/if}
							{/if}
							{#if !isAndroidTv() && !playerIsPip}
								{@render playerMenus()}
								{#if !audioOnly && playerElement}
									<Pip {playerElement} />
								{/if}
								{#if !audioOnly && Capacitor.getPlatform() !== 'android'}
									<button
										class="surface-container-highest"
										class:primary={$playerIsInWindowFullscreen}
										aria-label={$_('player.controls.fitScreen')}
										title={$_('player.controls.fitScreen')}
										onclick={toggleInWindowFullscreen}
									>
										<i>fit_screen</i>
									</button>
								{/if}
								{@render fullscreenToggle()}
							{/if}
						</nav>
					</nav>
				{/if}
			</svelte:element>
		{/if}
		{#if endScreenOpen && endScreen}
			{@const EndScreen = endScreen}
			<EndScreen
				videos={data.video.recommendedVideos.filter((item) => !isItemFiltered(item))}
				onReplay={() => {
					endScreenOpen = false;
					if (!playerElement) return;
					playerElement.currentTime = 0;
					void playerElement.play();
				}}
			/>
		{/if}
		{#if autoplayLeft !== undefined}
			<div class="autoplay-countdown" role="status">
				<div class="autoplay-countdown-content surface-container-highest">
					<p>{$_('player.upNextIn', { count: autoplayLeft })}</p>
					<nav class="autoplay-countdown-actions">
						<button class="border" onclick={cancelAutoplay}>{$_('cancel')}</button>
						<button
							onclick={() => {
								cancelAutoplay();
								void goToNextVideo(data.video, data.playlistId, false, playerIsPip);
							}}>{$_('player.playNow')}</button
						>
					</nav>
				</div>
			</div>
		{/if}
		{#if playbackError}
			<div class="player-error" role="alert">
				<div class="player-error-content surface-container-highest">
					<nav class="player-error-actions">
						<button
							onclick={() => retryPlayback()}
							disabled={isRetryingPlayback || localFallbackInProgress}
						>
							<i>{isRetryingPlayback ? 'hourglass_top' : 'refresh'}</i>
							{isRetryingPlayback ? $_('player.retrying') : $_('player.retry')}
						</button>
						{#if playbackError.source !== 'youtubeEmbed' && canEmbed()}
							<button
								class="border"
								onclick={startEmbed}
								disabled={isRetryingPlayback || localFallbackInProgress}
							>
								<i>smart_display</i>
								{$_('player.watchAsEmbed')}
							</button>
						{/if}
						<a
							class="button border"
							href={`https://www.youtube.com/watch?v=${data.video.videoId}`}
							target="_blank"
							rel="noopener noreferrer"
						>
							<i>open_in_new</i>
							{$_('player.watchOnYouTube')}
						</a>
					</nav>
					<h5>{$_('player.playbackErrorTitle')}</h5>
					<p>{playbackErrorMessage(playbackError.source)}</p>
					{#if playbackError.code !== undefined}
						<p class="player-error-detail">
							{$_('player.errorCode', { code: playbackError.code })}
						</p>
					{/if}
					{#if isUnrestrictedPlatform() && !isYTBackend() && data.video.fallbackPatch !== 'youtubejs'}
						<p>{$_('player.retryText')}</p>
						<nav class="player-error-actions">
							<button
								class="border"
								onclick={() => retryPlayback(true)}
								disabled={isRetryingPlayback || localFallbackInProgress}
							>
								{$_('player.enableYoutubejsTemp')}
							</button>
							<button
								class="border"
								onclick={() => {
									playerYouTubeJsFallback.set(true);
									retryPlayback(true);
								}}
								disabled={isRetryingPlayback || localFallbackInProgress}
							>
								{$_('player.enableYoutubejsPerm')}
							</button>
						</nav>
					{/if}
				</div>
			</div>
		{/if}
	{/if}
</div>

{#if data.video.premium}
	<article class="video-placeholder">
		<p>{$_('premium')}</p>
	</article>
	<div class="space"></div>
{/if}

<style>
	.shortcut-hint {
		position: absolute;
		top: 12%;
		left: 50%;
		transform: translateX(-50%);
		padding: 0.5rem 1rem;
		border-radius: 999px;
		background: rgba(0, 0, 0, 0.7);
		color: #fff;
		font-size: 1rem;
		pointer-events: none;
		z-index: 5;
	}
	.embedded-video-hidden {
		display: none;
	}

	#player-container {
		position: relative;
		width: 100%;
	}

	.full-window {
		max-height: none !important;
		max-width: none !important;
		height: 100dvh;
	}

	/*
	 * The picture-in-picture window is a window onto the page, painted edge to
	 * edge: anything else painting in the video's rectangle — the page's
	 * background, a control, the site's own rounding — shows as a band or a
	 * corner beside the video. The window shows the video alone, the page
	 * becomes exactly the video, and the player is its whole width.
	 */
	:global(html.android-pip-page),
	:global(body.android-pip-page) {
		background-color: black !important;
	}

	.full-window.android-pip {
		/* The page's own scroller is what the window reads its sliding from. */
		position: absolute;
		top: 0;
		left: 0;
		z-index: 2147483647;
		width: 100vw;
		height: 100vh;
		overflow: hidden;
		background-color: black;
		border-radius: 0;
	}

	.android-pip video,
	.android-pip video[poster] {
		width: 100%;
		height: 100%;
		max-width: none;
		max-height: none;
		object-fit: contain;
		background-color: black;
	}

	/* The page is scrolled to its top and its chrome is gone: it is the video. */
	:global(#main-content.android-pip-main) {
		padding-left: 0 !important;
		padding-right: 0 !important;
		background-color: black !important;
	}

	#player-controls {
		position: absolute;
		bottom: 0;
		left: 0;
		right: 0;
		padding: 10px;
	}

	/* The control row never wraps, so on a narrow player (a phone, or an iPad in landscape whose
	   user agent says Macintosh and so also shows the volume slider) the last buttons ran past the
	   edge: picture in picture, fit to window and full screen were out of reach. Square 44 px
	   buttons with a small gap put all seven inside 360 px. */
	#player-controls > nav {
		min-width: 0;
		gap: 0.25rem;
	}

	#player-controls > nav > nav {
		min-width: 0;
		gap: 0.25rem;
	}

	#player-controls > nav > nav > :global(button:not(.chip)) {
		flex: 0 0 auto;
		inline-size: 2.75rem;
		min-inline-size: 2.75rem;
		block-size: 2.75rem;
		padding-inline: 0;
		margin: 0;
	}

	#mobile-time {
		margin-left: auto;
		flex-shrink: 0;
	}

	#player-top-controls {
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		z-index: 2;
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 10px;
		pointer-events: none;
	}

	#player-top-controls button {
		flex-shrink: 0;
		margin: 0;
		pointer-events: auto;
	}

	.player-title {
		display: block;
		min-width: 0;
		margin: 0;
		font-size: 18px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.controls-hidden-manually #player-controls:not(.touch),
	.controls-hidden-manually #player-top-controls {
		opacity: 0 !important;
		visibility: hidden !important;
		transition: none !important;
	}

	#mobile-time .chip {
		border: none;
		margin: 0;
	}

	/* The web player's bar: white icons over a soft gradient, no box behind each. */
	#player-controls.plain {
		padding: 2rem 10px 6px;
		background: linear-gradient(to top, rgb(0 0 0 / 0.8), rgb(0 0 0 / 0.45) 55%, transparent);
		color: #fff;
	}

	#player-top-controls.plain {
		background: linear-gradient(to bottom, rgb(0 0 0 / 0.55), transparent);
	}

	/* The buttons carry a filled surface class of their own, set with !important. */
	#player-controls.plain :global(:is(button, .chip, .volume-control)),
	#player-controls.touch :global(button),
	#player-top-controls.plain :is(button, .chip) {
		background-color: transparent !important;
		color: #fff !important;
	}

	#player-controls :global(menu) {
		color: var(--on-surface);
		text-align: start;
	}

	#player-controls.plain > nav {
		margin-top: 0;
	}

	#player-controls.plain > nav > .max {
		flex: 1 1 0;
		min-width: 0;
	}

	/* A thin volume bar in the row's own white, not a second seek bar. */
	#player-controls.plain .volume-control {
		padding-block: 0;
	}

	#player-controls.plain .player-slider.volume {
		width: 5rem;
		height: 4px;
	}

	#player-controls.plain .player-slider.volume :global(.range) {
		background: #fff;
		opacity: 1;
	}

	#player-controls.plain .player-slider.volume :global(.track) {
		background: rgb(255 255 255 / 0.35);
	}

	#player-controls.plain .player-slider.volume :global([data-melt-slider-thumb]) {
		width: 0.75rem;
		height: 0.75rem;
		border-radius: 50%;
		background: #fff;
	}

	/* A very narrow window with a mouse keeps its buttons rather than the chapter's name. */
	@media (max-width: 30rem) {
		#player-controls.plain :global(.chapter-row) {
			display: none;
		}
	}

	.time-label {
		flex: none;
		margin: 0;
		font-size: 0.875rem;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	button.time-label {
		min-block-size: 2.75rem;
		padding-inline: 0.5rem;
	}

	.live.behind {
		opacity: 0.5;
	}

	#player-controls:is(.plain, .touch) :global(.chapter-row) {
		margin: 0;
		min-width: 0;
		flex: 0 1 auto;
	}

	#player-controls:is(.plain, .touch) :global(.chapter-button) {
		block-size: 2.75rem;
		min-width: 0;
		margin: 0;
		padding-inline: 0.5rem;
		font-size: 0.875rem;
	}

	#player-controls:is(.plain, .touch) :global(.chapter-button > i) {
		display: none;
	}

	#player-controls:is(.plain, .touch) :global(.chapter-title::before) {
		content: '· ';
	}

	#player-controls.touch {
		--inset: 0.25rem;
		--bar: 0px;
		top: 0;
		padding: 0;
		color: #fff;
		pointer-events: none;
	}

	#player-controls.touch.fullscreen {
		--inset: max(1.5rem, env(safe-area-inset-left), env(safe-area-inset-right));
		--bar: max(1rem, env(safe-area-inset-bottom));
	}

	#player-controls.touch .chrome {
		position: absolute;
		display: flex;
		align-items: center;
		gap: 0.25rem;
		transition:
			opacity 200ms linear,
			visibility 200ms;
	}

	#player-controls.touch:not(.show) .chrome {
		opacity: 0;
		visibility: hidden;
	}

	#player-controls.touch .scrim {
		inset: 0;
		background: rgb(0 0 0 / 0.4);
	}

	#player-controls.touch .touch-top {
		top: var(--bar);
		left: var(--inset);
		right: var(--inset);
	}

	#player-controls.touch .touch-top {
		justify-content: flex-end;
	}

	#player-controls.touch .touch-clock {
		margin-inline-end: auto;
	}

	#player-controls.touch .spacer {
		flex: 1;
	}

	#player-controls.touch .touch-center {
		/* A little high: the captions sit above the bottom row. */
		top: 45%;
		left: 50%;
		transform: translate(-50%, -50%);
		gap: 2rem;
	}

	#player-controls.touch .touch-bottom {
		left: var(--inset);
		right: var(--inset);
		bottom: calc(var(--bar) + 0.875rem);
	}

	#player-controls.touch .touch-bottom > .time-label {
		padding-inline-start: 0.5rem;
	}

	#player-controls.touch :global(button:not(.chapter-button, .time-label)) {
		flex: none;
		inline-size: 2.75rem;
		min-inline-size: 2.75rem;
		block-size: 2.75rem;
		padding: 0;
		margin: 0;
	}

	#player-controls.touch :global(button) {
		pointer-events: auto;
	}

	#player-controls.touch .touch-center :global(button) {
		border-radius: 50% !important;
		background-color: rgb(0 0 0 / 0.35) !important;
	}

	#player-controls.touch .touch-center button > i {
		font-size: 2rem;
	}

	#player-controls.touch .touch-center :global(button.play-button) {
		inline-size: 4rem;
		min-inline-size: 4rem;
		block-size: 4rem;
	}

	#player-controls.touch .touch-center :global(.play-button > i) {
		font-size: 2.75rem;
	}

	/* The seek preview takes the middle while the bar is dragged. */
	#player-controls.touch .touch-center.seeking {
		visibility: hidden;
	}

	/* The buffering ring takes the middle. */
	#player-controls.touch .touch-center.busy :global(.play-button) {
		visibility: hidden;
	}

	#player-controls.touch .touch-clock {
		padding-inline-start: 0.5rem;
		font-size: 0.875rem;
	}

	#player-controls.touch .touch-top :global(menu.player-settings) {
		position: fixed;
	}

	/* The seek bar lies on the bottom edge; its target reaches up into the picture. */
	#player-controls.touch :global(.player-slider.full-width) {
		position: absolute;
		left: var(--inset);
		right: var(--inset);
		bottom: var(--bar);
		width: auto;
		height: 1rem;
		pointer-events: auto;
	}

	#player-controls.touch :global(.player-slider.full-width::before) {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		top: -1rem;
		bottom: 0;
	}

	#player-controls.touch:not(.show) :global(.player-slider.full-width) {
		pointer-events: none;
	}

	#player-controls.touch:not(.show) :global([data-melt-slider-thumb]),
	#player-controls.touch.fullscreen:not(.show) :global(.player-slider.full-width) {
		visibility: hidden;
	}

	/* The top left is free on a finger's layout: the skip offer and notices go there. */
	#player-container:has(#player-controls.touch)
		> :global(:is(.player-skip, .player-notice).raised) {
		top: 4px;
		bottom: auto;
		left: 4px;
		right: auto;
		max-width: calc(100% - 10rem);
	}

	.contain-video {
		max-height: 80vh;
		max-width: calc(80vh * 16 / 9);
		overflow: hidden;
		position: relative;
		flex: 1;
		background-color: black;
		aspect-ratio: 16 / 9;
	}

	/* A phone on its side is shorter than 80vh plus the top bar, which pushed the
	   control bar off the bottom of the screen. */
	@media (orientation: landscape) and (max-height: 500px) {
		.contain-video {
			max-height: calc(100dvh - 7.5rem);
			max-width: calc((100dvh - 7.5rem) * 16 / 9);
		}
	}

	.tv-contain-video {
		height: 100vh;
		width: calc(100vh * 16 / 9);
		max-width: 100vw;
		max-height: 100vh;
		overflow: hidden;
		position: relative;
		flex: 1;
		background-color: black;
		aspect-ratio: 16 / 9;
	}

	.contain-video.audio-only,
	.tv-contain-video.audio-only {
		width: 100%;
		max-width: none;
		max-height: none;
		height: auto;
		min-height: 76px;
		aspect-ratio: auto;
		overflow: visible;
		background-color: transparent;
	}

	.audio-only video {
		display: none;
	}

	.audio-only #player-controls {
		position: relative;
		bottom: auto;
		left: auto;
		right: auto;
		margin: 2rem 0 0;
	}

	.audio-only #mobile-time {
		position: static;
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
		padding: 0 0 1rem;
	}

	.audio-only:focus-within {
		z-index: 10;
	}

	@media screen and (min-width: 1001px) {
		.audio-only :global(menu.player-settings) {
			top: 100%;
			bottom: auto;
			transform: none !important;
		}
	}

	video[poster] {
		height: 100%;
		width: 100%;
	}

	video {
		position: absolute;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		max-height: 100%;
		max-width: 100%;
		object-fit: contain;
		background-color: black;
	}

	.chip {
		background-color: var(--surface-container-highest);
		color: var(--on-surface);
		border: none;
	}

	.hide-cursor {
		cursor: none;
	}

	.autoplay-countdown {
		position: absolute;
		inset: 0;
		z-index: 19;
		display: flex;
		align-items: center;
		justify-content: center;
		background-color: rgba(0, 0, 0, 0.6);
		text-align: center;
	}

	.autoplay-countdown-content {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 12px;
		padding: 16px 24px;
		border-radius: 16px;
	}

	.autoplay-countdown-actions {
		display: flex;
		gap: 8px;
	}

	.player-error {
		position: absolute;
		inset: 0;
		z-index: 20;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 16px;
		background-color: rgba(0, 0, 0, 0.72);
		text-align: center;
		overflow-y: auto;
	}

	.player-error-content {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
		width: 100%;
		max-width: 560px;
		max-height: 100%;
		padding: 20px;
		border-radius: var(--border-radius);
		overflow-y: auto;
	}

	.player-error-content h5,
	.player-error-content p {
		margin: 0;
	}

	.player-error-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		justify-content: center;
	}

	.player-error-detail {
		max-width: 100%;
		font-size: 0.85em;
		opacity: 0.8;
		word-break: break-word;
		white-space: pre-wrap;
	}
</style>
