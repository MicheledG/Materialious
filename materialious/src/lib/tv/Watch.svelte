<script lang="ts">
	import { onDestroy, onMount, tick, untrack } from 'svelte';
	import { noteWatch } from '#lib/feed/feedActions';
	import type shaka from 'shaka-player/dist/shaka-player.ui';
	import { _, locale } from '#lib/i18n/index';
	import { captionName } from '#lib/languageNames';
	import Player from '#lib/components/player/Player.svelte';
	import {
		selectTextTrack,
		setTextTrackVisibility
	} from '#lib/components/player/ClosedCaptions.svelte';
	import {
		addPlaylistVideo,
		amSubscribed,
		deleteUnsubscribe,
		getComments,
		getPersonalPlaylists,
		refreshPersonalPlaylists,
		getVideoWatchHistory,
		postSubscribe
	} from '#lib/api/index';
	import type { Comment, PlaylistPage, VideoPlay } from '#lib/api/model';
	import type { ParsedDescription } from '#lib/description';
	import { isItemFiltered } from '#lib/filtering/index';
	import { loadEntirePlaylist } from '#lib/playlist';
	import { goToNextVideo, playlistIsOver } from '#lib/player/index';
	import { readOnReturn, returnPosition } from '#lib/player/returnPosition';
	import { get } from 'svelte/store';
	import { AUTOPLAY_SECONDS, shouldCountdown, startCountdown } from '#lib/player/autoplayCountdown';
	import { getWatchDetails } from '#lib/watch';
	import { scheduledText } from '#lib/age';
	import { readyToPlay, startedVideos, startsAtMs } from '#lib/upcoming';
	import { behindLiveEdge } from '#lib/player/liveEdge';
	import { mergeWatchDetails } from '#lib/watchDetails';
	import { startupBegin } from '#lib/startupTiming';
	import {
		activeCaptionTrack,
		playerAutoplayNextByDefaultStore,
		playerDefaultPlaybackSpeed,
		playerSavePlaybackPositionStore,
		watchHistoryEnabledStore,
		invidiousAuthStore,
		rawMasterKeyStore,
		videoQueueStore,
		playlistSettingsStore
	} from '#lib/store';
	import Avatar from './Avatar.svelte';
	import Confirm from './Confirm.svelte';
	import { commentAge, localeFormat } from './format';
	import Icon from './Icon.svelte';
	import Preview from './Preview.svelte';
	import Status from './Status.svelte';
	import Thumb from './Thumb.svelte';
	import { clockText, commentChunks, compactCount, toItem, type TvItem } from './items';
	import { previewAt, type Previews } from './previewLookup';
	import { loadPreviews } from './storyboard';
	import { WATCH_LATER } from './lists';
	import {
		currentScreen,
		openPrevious,
		openVideo,
		pop,
		push,
		registerBack,
		registerKeys,
		reopenVideo,
		showToast,
		subscriptionChange,
		unsubscribed,
		whenGone,
		type Played
	} from './nav';
	import { playerNotice, skipOffer } from '#lib/player/playerNotice';
	import { ensureLikedIds, likedIds, toggleLike } from '#lib/liked';
	import { applyLoad, applyQueueCommand, queueItems, tvReceiver } from './remote';
	import { isTizenTv } from '#lib/platform';
	import { idleState, type Command, type RemoteState } from '#lib/remote/protocol';
	import type { TvKey } from './keys';

	let {
		videoId,
		playlistId = null,
		startTime,
		leftTime,
		startPaused = false,
		short = false,
		shortIds = [],
		played = []
	}: {
		videoId: string;
		playlistId?: string | null;
		startTime?: number;
		leftTime?: number;
		startPaused?: boolean;
		short?: boolean;
		shortIds?: string[];
		played?: Played[];
	} = $props();

	type Data = { video: VideoPlay; content: ParsedDescription; playlistId: string | null };

	let data = $state<Data | undefined>();
	// 'upcoming': a scheduled video, with its start in place of the player.
	let status = $state<'loading' | 'ready' | 'error' | 'upcoming'>('loading');
	let playerElement: HTMLMediaElement | undefined = $state();
	let shakaPlayer: shaka.Player | undefined = $state();
	let currentTime = $state(0);
	let userManualSeeking = $state(false);
	let showControlsBound = $state(false);
	let segments = $state<never[]>([]);

	let controls = $state(false);
	type MenuKind =
		| 'captions'
		| 'speed'
		| 'quality'
		| 'chapters'
		| 'save'
		| 'description'
		| 'comments'
		| 'more'
		| 'unsubscribe';
	let menu = $state<null | MenuKind>(null);
	// The up-next drawer: a peek at the bottom edge, pulled up with Down from the buttons.
	let drawer = $state(false);
	let subscribed = $state<boolean | undefined>();
	let playlists = $state<PlaylistPage[] | null>(null);
	let comments = $state<Comment[]>([]);
	let commentsStatus = $state<'idle' | 'loading' | 'ready' | 'empty' | 'error'>('idle');
	let moreComments: (() => Promise<{ comments: Comment[]; getContinuation?: unknown }>) | undefined;
	let commentSort = $state<'top' | 'new'>('top');
	// A comment whose replies are open, and where it stood in the list.
	let replyTo = $state<Comment | null>(null);
	let replyAt = 0;
	let replyList = $state<Comment[]>([]);
	let repliesStatus = $state<'loading' | 'ready' | 'empty' | 'error'>('loading');
	let previews = $state<Previews | undefined>();
	const signedIn = $derived(!!$rawMasterKeyStore || !!$invidiousAuthStore);
	let paused = $state(false);
	let buffering = $state(false);
	// Until the first frame plays; the one spinner covers it as it covers a later stall.
	let starting = $state(true);
	let ending = $state<number | null>(null);
	// Which of the two buttons of the countdown card OK presses.
	let endChoice = $state<'play' | 'cancel'>('play');
	let seekOffset = $state(0);
	let hud = $state(false);
	let upNext = $state<TvItem[]>([]);
	let duration = $state(0);

	let rootElement: HTMLElement | undefined = $state();
	let playButton: HTMLElement | undefined = $state();
	let hideTimer: ReturnType<typeof setTimeout> | undefined;
	let seekTimer: ReturnType<typeof setTimeout> | undefined;
	let hudTimer: ReturnType<typeof setTimeout> | undefined;
	let startTimer: ReturnType<typeof setTimeout> | undefined;
	const UPCOMING_POLL = 30_000;
	let stopCountdown: (() => void) | undefined;
	let seekBase = 0;
	let held = 0;
	let loadId = 0;

	// This player's place in the stack, and the watch an earlier one left there when the channel
	// covered it: it is recorded once, when the screen is left for good.
	const screen = currentScreen();
	const earlier = screen?.watch;
	earlier?.cancel();

	// The set has one hardware decoder and little memory: an app sent to the background gives both
	// back, and picks the video up from where it was when it returns.
	let away = $state(false);
	let leftAt: number | undefined;
	let hiddenAt = 0;
	let leftPaused = false;
	// The YouTube frame took over from the player: it comes back as before.
	let embedded = false;
	// The watch went on to the screen that shows this video again: it is not recorded here.
	let handedOver = false;

	/** What was watched here so far, with what an earlier screen of this video saw. */
	function watchSignal() {
		// Nothing of a video that has not started is a watch.
		const signal =
			data && !data.video.isUpcoming
				? {
						channelId: data.video.authorId,
						title: data.video.title,
						keywords: data.video.keywords,
						watchedSeconds: currentTime,
						durationSeconds: data.video.lengthSeconds
					}
				: earlier?.signal;
		if (signal) signal.watchedSeconds = Math.max(currentTime, earlier?.signal.watchedSeconds ?? 0);
		return signal;
	}

	function onVisibility() {
		if (!isTizenTv()) return;
		if (document.hidden) {
			if (away || status !== 'ready') return;
			leftAt = live ? undefined : currentTime;
			hiddenAt = Date.now();
			// Before the first frame, and while the stream is built again, the element is paused by itself.
			leftPaused = starting
				? startPaused
				: !!playerElement?.paused && !playerElement.ended && playerElement.readyState >= 2;
			cancelCountdown();
			away = true;
		} else if (away) {
			comeBack();
		} else if (status === 'loading' && leftTime !== undefined && startTime !== undefined) {
			// Asleep again before the account answered: it may have moved since.
			startKnown = false;
			void load();
		}
	}

	function comeBack() {
		const signal = watchSignal();
		handedOver = true;
		reopenVideo(
			leftAt,
			signal && { signal, cancel: () => {}, recorded: earlier?.recorded ?? false },
			leftPaused,
			embedded ? undefined : hiddenAt
		);
	}

	const SEEK_STEP = 10;
	const HIDE_AFTER = 5000;

	const live = $derived(!!data?.video.liveNow);
	// Whether the live is being watched behind its edge, which moves on also while paused.
	let behind = $state(false);
	function readEdge() {
		if (shakaPlayer && playerElement)
			behind = behindLiveEdge(shakaPlayer.seekRange().end, playerElement.currentTime);
	}
	$effect(() => {
		if (!live || !controls) return;
		untrack(readEdge);
		const interval = setInterval(readEdge, 1000);
		return () => clearInterval(interval);
	});

	function goLive() {
		if (!shakaPlayer || !playerElement) return;
		shakaPlayer.goToLive();
		void playerElement.play().catch(() => {});
		behind = false;
	}
	const chapters = $derived(data?.content.timestamps ?? []);
	const total = $derived(data?.video.lengthSeconds || duration || 0);
	// The bar, the times and the chapter name read the playhead only while they can be seen: a
	// hidden bar would otherwise rewrite its own style and text four times a second under the
	// video for nothing.
	let shownTime = $state(0);
	$effect(() => {
		const now = currentTime;
		if (controls || hud || ending !== null) shownTime = now;
	});
	const position = $derived(seekOffset !== 0 ? clamp(seekBase + seekOffset) : shownTime);
	const fraction = $derived(total > 0 ? Math.min(1, Math.max(0, position / total)) : 0);
	const chapter = $derived(
		chapters.filter((entry) => entry.time <= position).slice(-1)[0] as
			{ title: string; time: number } | undefined
	);

	function clamp(time: number): number {
		return Math.min(Math.max(time, 0), total || time);
	}

	// ---- loading

	// Where the player starts, once the account has said whether another device moved the video.
	let start = $state(untrack(() => ({ at: startTime, held: false })));
	let startKnown = untrack(() => leftTime === undefined || startTime === undefined);

	async function findStart(mine: number) {
		if (startKnown || !$watchHistoryEnabledStore || !$playerSavePlaybackPositionStore) return;
		const saved = await readOnReturn(async () => ({ entry: await getVideoWatchHistory(videoId) }));
		if (mine !== loadId) return;
		const found = returnPosition({ at: startTime!, time: leftTime! }, saved?.entry);
		start = { at: found.start, held: found.held };
		// No answer: a load tried again asks again.
		startKnown = !!saved;
	}

	function waitForStart() {
		clearTimeout(startTimer);
		startTimer = setTimeout(() => {
			if (document.hidden) waitForStart();
			else void load(true);
		}, UPCOMING_POLL);
	}

	/** `quiet` asks again about a scheduled video, leaving its screen up. */
	async function load(quiet = false) {
		const mine = ++loadId;
		clearTimeout(startTimer);
		if (!quiet) status = 'loading';
		startupBegin(videoId);
		try {
			// Before the page is asked for: opening the video stamps its history entry.
			await findStart(mine);
			if (mine !== loadId) return;
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- a local lookup, not state
			const search = new URLSearchParams();
			if (playlistId) search.set('playlist', playlistId);
			// The player starts from the plain streams alone; the page's own responses (channel,
			// description, recommendations, chapters) follow the first frame and fill in below.
			const details = await getWatchDetails(
				videoId,
				{ searchParams: search },
				{ comments: false, progressive: true }
			);
			if (mine !== loadId) return;
			const { video } = details;
			// Started, but the streams are not there yet: the screen stays.
			if (quiet && !video.isUpcoming && !video.premium && !readyToPlay(video)) {
				waitForStart();
				return;
			}
			data = { video, content: details.content, playlistId: details.playlistId };
			if (video.isUpcoming) {
				status = 'upcoming';
				waitForStart();
				return;
			}
			status = 'ready';
			if (details.video.detailsPending) {
				details.streamed.details
					?.then((late) => {
						if (mine !== loadId || !data || data.video.videoId !== late.video.videoId) return;
						const video = mergeWatchDetails(data.video, late.video);
						data = { ...data, video, content: late.content };
						void followDetails(video, mine);
					})
					.catch(() => {});
				void details.streamed.captions
					?.then((captions) => {
						if (mine === loadId && data) data = { ...data, video: { ...data.video, captions } };
					})
					.catch(() => {});
			} else {
				void followDetails(details.video, mine);
			}
		} catch (failure) {
			// The beacon of a debug build carries warnings: the reason is not lost with the retry screen.
			console.warn('[Watch] The video page did not load', {
				videoId,
				error: failure instanceof Error ? failure.message : String(failure)
			});
			if (mine !== loadId) return;
			if (quiet) waitForStart();
			else status = 'error';
		}
	}

	/** What the screen builds from the page's own responses: the next videos, the subscription, the seek previews. */
	async function followDetails(video: VideoPlay, mine: number) {
		void prepareUpNext(video);
		void loadSubscribed(video);
		void loadPreviews(video, video.lengthSeconds)
			.then((found) => {
				if (mine === loadId) previews = found;
			})
			.catch(() => {});
	}

	async function loadSubscribed(video: VideoPlay) {
		if (!signedIn || !video.authorId) return;
		subscribed = await amSubscribed(video.authorId).catch(() => undefined);
	}

	async function toggleSubscribe() {
		if (!data) return;
		try {
			if (subscribed) {
				await deleteUnsubscribe(data.video.authorId);
				unsubscribed.set({ id: data.video.authorId, name: data.video.author });
			} else await postSubscribe(data.video.authorId, data.video.author);
			subscribed = !subscribed;
			subscriptionChange.set({ id: data.video.authorId, subscribed });
			showToast(subscribed ? $_('tv.subscribed') : $_('tv.unsubscribed'));
		} catch {
			showToast($_('tv.loadFailed'));
		}
	}

	async function prepareUpNext(video: VideoPlay) {
		const items: TvItem[] = [];
		try {
			if (playlistId) {
				const playlist = await loadEntirePlaylist(playlistId);
				const index = playlist.videos.findIndex((entry) => entry.videoId === video.videoId);
				// With loop on the list starts over after its last entry.
				const loop = get(playlistSettingsStore)[playlistId]?.loop;
				const from = loop && index === playlist.videos.length - 1 ? 0 : index + 1;
				for (const entry of playlist.videos.slice(from, from + 12)) {
					const item = toItem(entry);
					if (item) items.push(item);
				}
			}
		} catch {
			// The recommendations below are the fallback.
		}
		if (items.length === 0) {
			for (const entry of startedVideos(video.recommendedVideos)) {
				if (isItemFiltered(entry)) continue;
				const item = toItem(entry);
				if (item) items.push(item);
				if (items.length >= 12) break;
			}
		}
		upNext = items;
	}

	onMount(() => {
		if (signedIn) void ensureLikedIds();
		void load();
		const releaseKeys = registerKeys(handleKey);
		const releaseBack = registerBack(back);
		document.addEventListener('visibilitychange', onVisibility);
		return () => {
			document.removeEventListener('visibilitychange', onVisibility);
			releaseKeys();
			releaseBack();
		};
	});

	onDestroy(() => {
		const signal = watchSignal();
		if (signal && screen && !earlier?.recorded && !handedOver) {
			const watch = { signal, cancel: () => {}, recorded: false };
			screen.watch = watch;
			watch.cancel = whenGone(screen.uid, () => {
				watch.recorded = true;
				noteWatch({ ...signal, authorId: signal.channelId });
			});
		}
		clearTimeout(hideTimer);
		clearTimeout(seekTimer);
		clearTimeout(hudTimer);
		// An answer still on its way must not start the poll again.
		loadId++;
		clearTimeout(startTimer);
		stopCountdown?.();
	});

	// ---- phone as remote (docs/REMOTE-AND-CAST.md)

	function remoteSnapshot(): RemoteState {
		const element = playerElement;
		if (!data) return { ...idleState, videoId, status: 'loading', queue: queueItems() };
		const tracks = data.video.captions.map((track, index) => ({
			id: String(index),
			label: String(track.label).slice(0, 80)
		}));
		const activeIndex = data.video.captions.findIndex((track) => track.url === $activeCaptionTrack);
		const status: RemoteState['status'] = !element
			? 'loading'
			: element.ended
				? 'ended'
				: paused
					? 'paused'
					: buffering
						? 'buffering'
						: 'playing';
		return {
			videoId: data.video.videoId,
			title: data.video.title.slice(0, 200),
			author: data.video.author.slice(0, 120),
			status,
			position: Math.min(Math.max(0, currentTime), 24 * 3600),
			duration: Math.min(Math.max(0, total), 24 * 3600),
			volume: element ? Math.min(1, Math.max(0, element.volume)) : 1,
			muted: element ? element.muted : false,
			speed: element ? Math.min(2, Math.max(0.25, element.playbackRate)) : 1,
			live,
			captions: { tracks, active: activeIndex >= 0 ? String(activeIndex) : null },
			queue: queueItems(),
			index: -1
		};
	}

	function remoteExec(command: Command) {
		const element = playerElement;
		switch (command.type) {
			case 'play':
				if (element) void element.play().catch(() => {});
				break;
			case 'pause':
				if (element) element.pause();
				break;
			case 'seek':
				if (element && !live) {
					element.currentTime = clamp(command.to);
					currentTime = element.currentTime;
				}
				break;
			case 'seekBy':
				if (element && !live) {
					element.currentTime = clamp(element.currentTime + command.delta);
					currentTime = element.currentTime;
				}
				break;
			case 'volume':
				if (element) {
					element.volume = command.level;
					if (command.level > 0) element.muted = false;
				}
				break;
			case 'mute':
				if (element) element.muted = command.muted;
				break;
			case 'captions': {
				const track =
					command.track === null || !data ? undefined : data.video.captions[Number(command.track)];
				if (track) void selectTextTrack(track.url);
				else if (command.track === null) setTextTrackVisibility(false);
				break;
			}
			case 'speed':
				if (element) element.playbackRate = command.rate;
				if (!live) playerDefaultPlaybackSpeed.set(command.rate);
				break;
			case 'next':
				void playNext();
				break;
			case 'previous':
				playPrevious();
				break;
			case 'stop':
				if (element) element.pause();
				pop();
				break;
			case 'load':
				applyLoad(command);
				break;
			default:
				applyQueueCommand(command);
		}
	}

	$effect(() => {
		const release = tvReceiver().setAdapter({ snapshot: remoteSnapshot, exec: remoteExec });
		return release;
	});

	// Anything the phone shows moved: tell it soon (the one-second tick covers the clock).
	$effect(() => {
		void data;
		void $activeCaptionTrack;
		void $videoQueueStore;
		void paused;
		void buffering;
		untrack(() => tvReceiver().changed());
	});

	$effect(() => {
		const element = playerElement;
		if (!element) return;
		const tell = () => tvReceiver().changed();
		const events = ['volumechange', 'ratechange', 'seeked', 'ended', 'loadedmetadata'];
		for (const name of events) element.addEventListener(name, tell);
		return () => {
			for (const name of events) element.removeEventListener(name, tell);
		};
	});

	// ---- the video element

	$effect(() => {
		const element = playerElement;
		if (!element) return;
		const sync = () => {
			paused = element.paused;
			duration = Number.isFinite(element.duration) ? element.duration : 0;
		};
		// Played or moved from the remote, a headset or the phone while the next video is counted down.
		const goesOn = () => {
			if (ending !== null) cancelCountdown();
		};
		const wait = () => (buffering = true);
		const go = () => {
			buffering = false;
			// Nothing plays to end the first wait.
			if (startPaused) starting = false;
			sync();
		};
		const started = () => {
			starting = false;
			go();
		};
		const failed = () => (starting = false);
		starting = true;
		const begin = () => {
			sync();
		};
		element.addEventListener('pause', sync);
		element.addEventListener('play', sync);
		element.addEventListener('play', goesOn);
		element.addEventListener('seeking', goesOn);
		element.addEventListener('durationchange', sync);
		element.addEventListener('waiting', wait);
		element.addEventListener('playing', started);
		element.addEventListener('error', failed);
		element.addEventListener('canplay', go);
		element.addEventListener('loadedmetadata', begin, { once: true });
		sync();
		return () => {
			element.removeEventListener('pause', sync);
			element.removeEventListener('play', sync);
			element.removeEventListener('play', goesOn);
			element.removeEventListener('seeking', goesOn);
			element.removeEventListener('durationchange', sync);
			element.removeEventListener('waiting', wait);
			element.removeEventListener('playing', started);
			element.removeEventListener('error', failed);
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
		if (!controls || paused || menu || drawer || ending !== null) return;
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
		drawer = false;
		(document.activeElement as HTMLElement | null)?.blur();
		rootElement?.focus({ preventScroll: true });
	}

	function isInside(element: Element | null): boolean {
		return !!element && !!rootElement && rootElement.contains(element);
	}

	function controlsHas(element: Element | null): boolean {
		return !!element && !!rootElement?.querySelector('.tv-controls')?.contains(element);
	}

	function openDrawer() {
		if (short || upNext.length === 0) return;
		drawer = true;
		clearTimeout(hideTimer);
		void tick().then(() => {
			rootElement
				?.querySelector<HTMLElement>('.tv-upnext .tv-card')
				?.focus({ preventScroll: true });
		});
	}

	function closeDrawer() {
		drawer = false;
		showControls(true);
	}

	// ---- seeking

	function seekBy(direction: 1 | -1, repeat: boolean) {
		if (!playerElement || live || !total) return;
		if (seekOffset === 0) seekBase = playerElement.currentTime;
		held = repeat ? held + 1 : 0;
		// Holding the key goes faster: 10 s, then 30 s, then a minute at a time.
		const step = SEEK_STEP * (held > 12 ? 6 : held > 5 ? 3 : 1);
		seekOffset += direction * step;
		if (clamp(seekBase + seekOffset) !== seekBase + seekOffset)
			seekOffset = clamp(seekBase + seekOffset) - seekBase;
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

	// A Shorts shelf plays on through its clips: Up and Down go back and forth.
	function shortAt(step: number): string | undefined {
		const index = shortIds.indexOf(videoId);
		return index === -1 ? undefined : shortIds[index + step];
	}

	function goShort(step: number): boolean {
		const target = shortAt(step);
		if (!target) {
			showToast($_('tv.noNext'));
			return false;
		}
		openVideo(target, null, undefined, true);
		return true;
	}

	async function playNext() {
		if (!data) return;
		if (short) {
			goShort(1);
			return;
		}
		// False at the end of a playlist: the recommendation the card named opens instead.
		if (
			($videoQueueStore.length > 0 || playlistId) &&
			(await goToNextVideo(data.video, playlistId))
		)
			return;
		const next = startedVideos(data.video.recommendedVideos).find(
			(entry) => !isItemFiltered(entry)
		);
		if (next) openVideo(next.videoId);
		else showToast($_('tv.noNext'));
	}

	const canPrevious = $derived(short ? !!shortAt(-1) : played.length > 0);

	function playPrevious() {
		if (!data || !canPrevious) return;
		if (short) goShort(-1);
		else openPrevious();
	}

	// Back from the channel builds the player again: the stack entry keeps the place.
	function openChannel() {
		if (!data) return;
		const entry = currentScreen();
		if (entry?.kind === 'watch') {
			entry.time = live || currentTime <= 0 ? undefined : currentTime;
			entry.paused = false;
			entry.left = Date.now();
		}
		push({ kind: 'channel', id: data.video.authorId, name: data.video.author });
	}
	const canNext = $derived(
		short
			? !!shortAt(1)
			: $videoQueueStore.length > 0 || !!playlistId || !!data?.video.recommendedVideos.length
	);

	// A panel was open when the video ended: what comes next waits until it is closed.
	let endedBehindMenu = $state(false);
	$effect(() => {
		if (menu || !endedBehindMenu) return;
		endedBehindMenu = false;
		untrack(() => {
			if (playerElement?.ended) void ended();
		});
	});

	async function ended() {
		if (!data) return;
		if (short) {
			// A panel is being read: the clip goes round again instead of taking it away.
			if (menu && playerElement) {
				playerElement.currentTime = 0;
				void playerElement.play().catch(() => {});
			} else goShort(1);
			return;
		}
		if (menu) {
			endedBehindMenu = true;
			return;
		}
		showControls(false);
		// With autoplay off a playlist goes on to its own end, not to a suggestion after it.
		let inPlaylist = !!playlistId;
		if (inPlaylist && !$playerAutoplayNextByDefaultStore) {
			const id = data.video.videoId;
			inPlaylist = !(await playlistIsOver(id, playlistId));
			// Replayed, left or a panel opened while the playlist was looked up.
			if (data?.video.videoId !== id || !playerElement?.ended) return;
			if (menu) {
				endedBehindMenu = true;
				return;
			}
		}
		if (
			!shouldCountdown({
				live,
				autoplayNext: $playerAutoplayNextByDefaultStore,
				inPlaylist,
				queued: $videoQueueStore.length
			})
		) {
			openDrawer();
			return;
		}
		stopCountdown?.();
		endChoice = 'play';
		// The buttons and the cards go away under this one: what has the focus would take it along.
		drawer = false;
		rootElement?.focus({ preventScroll: true });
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

	// What plays next, as playNext chooses it: a video queued by hand comes before the rest.
	const nextItem = $derived.by((): { title: string; thumb: string } | undefined => {
		const queued = $videoQueueStore[0];
		if (!queued) return upNext[0];
		return {
			title: queued.title,
			thumb: queued.thumbnail || `https://i.ytimg.com/vi/${queued.videoId}/hqdefault.jpg`
		};
	});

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

	let playlistsFailed = $state(false);
	async function loadPlaylists() {
		playlistsFailed = false;
		try {
			playlists = await getPersonalPlaylists();
		} catch {
			playlistsFailed = true;
		}
	}

	const liked = $derived(!!data && $likedIds.has(data.video.videoId));

	async function likeToggle() {
		if (!data) return;
		const video = data.video;
		try {
			const now = await toggleLike({
				videoId: video.videoId,
				title: video.title,
				authorId: video.authorId
			});
			showToast(now ? $_('tv.savedTo', { name: $_('tv.liked') }) : $_('tv.likeRemoved'));
		} catch {
			showToast($_('tv.loadFailed'));
		}
	}

	async function saveLater() {
		try {
			playlists = await getPersonalPlaylists();
			playlistsFailed = false;
			const list = playlists.find((entry) => WATCH_LATER(entry.playlistId, entry.title));
			if (list) return void (await saveTo(list));
		} catch {
			// The panel asks again, and says it when that fails too.
		}
		openMenu('save');
	}

	let saving = false;
	async function saveTo(list: PlaylistPage) {
		if (!data || saving) return;
		saving = true;
		try {
			await refreshPersonalPlaylists();
			await addPlaylistVideo(list.playlistId, data.video.videoId);
			showToast($_('tv.savedTo', { name: list.title }));
		} catch {
			showToast($_('tv.loadFailed'));
		}
		saving = false;
		closeMenu();
	}

	async function loadComments() {
		if (commentsStatus === 'loading' || commentsStatus === 'ready') return;
		commentsStatus = 'loading';
		try {
			const found = await getComments(videoId, { sort_by: commentSort });
			comments = found.comments;
			moreComments = found.getContinuation as typeof moreComments;
			commentsStatus = comments.length ? 'ready' : 'empty';
		} catch {
			commentsStatus = 'error';
		}
	}

	function toggleSort() {
		commentSort = commentSort === 'top' ? 'new' : 'top';
		comments = [];
		moreComments = undefined;
		commentsStatus = 'idle';
		void loadComments();
	}

	async function openReplies(comment: Comment, index: number) {
		replyTo = comment;
		replyAt = index;
		replyList = [];
		// The comment itself is shown in full, so one without replies opens too.
		const answered = !!comment.replies || !!comment.getReplies;
		repliesStatus = answered ? 'loading' : 'ready';
		void tick().then(() => focusMenu());
		if (!answered) return;
		try {
			const found = comment.getReplies
				? await comment.getReplies()
				: await getComments(videoId, {
						continuation: comment.replies?.continuation ?? '',
						sort_by: 'top'
					});
			if (replyTo !== comment) return;
			replyList = found.comments;
			repliesStatus = replyList.length ? 'ready' : 'empty';
		} catch {
			if (replyTo === comment) repliesStatus = 'error';
		}
	}

	function closeReplies() {
		replyTo = null;
		void tick().then(() => {
			const row = rootElement?.querySelectorAll<HTMLElement>('.tv-menu .tv-comment')[replyAt];
			(row ?? rootElement?.querySelector<HTMLElement>('.tv-menu button'))?.focus({
				preventScroll: true
			});
		});
	}

	const replyCount = (comment: Comment) =>
		comment.replies?.replyCount ?? (comment.getReplies ? 1 : 0);

	const replyText = (comment: Comment) => {
		const count = replyCount(comment);
		return count === 0 ? '' : count === 1 ? $_('tv.oneReply') : $_('tv.replies', { n: count });
	};

	async function nextComments() {
		const next = moreComments;
		const list = comments;
		moreComments = undefined;
		if (!next) return;
		try {
			const found = await next();
			// Another order may have replaced the list meanwhile.
			if (comments !== list) return;
			comments = [...comments, ...found.comments];
			moreComments = found.getContinuation as typeof moreComments;
		} catch {
			// What is loaded stays, and the next comment reached asks again.
			if (comments === list) moreComments = next;
		}
	}

	const descriptionLines = $derived(
		(data?.video.description ?? '')
			.replace(/<br\s*\/?>/gi, '\n')
			.replace(/<[^>]+>/g, '')
			.split('\n')
			.map((line) => line.trim())
			.filter(Boolean)
	);

	function seekFromLine(line: string) {
		const found = line.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})\b/);
		if (!found) return;
		seekTo(Number(found[1] ?? 0) * 3600 + Number(found[2]) * 60 + Number(found[3]));
	}

	// Where Back leads from a panel: the row of More it was opened from, or the button of the bar.
	let menuOpener: HTMLElement | null = null;
	let menuParentRow = -1;

	const menuRows = () =>
		Array.from(rootElement?.querySelectorAll<HTMLElement>('.tv-menu .tv-menu-row') ?? []);

	function leaveMenu() {
		const row = menuParentRow;
		if (row < 0) return closeMenu();
		menuParentRow = -1;
		menu = 'more';
		void tick().then(() => menuRows()[row]?.focus({ preventScroll: true }));
	}

	function openMenu(kind: MenuKind) {
		if (kind === 'save' && !playlists) void loadPlaylists();
		if (kind === 'comments') {
			replyTo = null;
			void loadComments();
		}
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
		const active = document.activeElement as HTMLElement | null;
		if (!menu) {
			menuOpener = controlsHas(active) ? active : null;
			menuParentRow = -1;
		} else if (menu === 'more' && kind !== 'more') {
			menuParentRow = menuRows().indexOf(active as HTMLElement);
		}
		menu = kind;
		clearTimeout(hideTimer);
		void tick().then(() => {
			focusMenu(true);
		});
	}

	function focusMenu(force = false) {
		const inside =
			document.activeElement &&
			rootElement?.querySelector('.tv-menu')?.contains(document.activeElement);
		if (inside && !force) return;
		const selected = rootElement?.querySelector<HTMLElement>('.tv-menu .tv-selected');
		const first = rootElement?.querySelector<HTMLElement>('.tv-menu [data-tv-first]');
		(selected ?? first ?? rootElement?.querySelector<HTMLElement>('.tv-menu button'))?.focus({
			preventScroll: true
		});
	}

	$effect(() => {
		if (status === 'error' || status === 'upcoming')
			void tick().then(() =>
				rootElement?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
			);
	});
	$effect(() => {
		void commentsStatus;
		void repliesStatus;
		void playlists;
		void playlistsFailed;
		if (menu) void tick().then(() => focusMenu());
	});

	function closeMenu() {
		menu = null;
		const opener = menuOpener;
		menuOpener = null;
		menuParentRow = -1;
		if (opener?.isConnected) opener.focus({ preventScroll: true });
		showControls(!opener?.isConnected);
	}

	function pickQuality(track?: shaka.extern.VideoTrack) {
		if (!shakaPlayer) return;
		if (track) {
			shakaPlayer.configure({ abr: { enabled: false } });
			shakaPlayer.selectVideoTrack(track, true);
			abrOn = false;
		} else {
			shakaPlayer.configure({ abr: { enabled: true } });
			abrOn = true;
		}
		closeMenu();
	}

	const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

	function pickSpeed(rate: number) {
		if (playerElement) playerElement.playbackRate = rate;
		// A live's speed is its own: the default is for the videos.
		if (!live) playerDefaultPlaybackSpeed.set(rate);
		speed = rate;
		closeMenu();
	}

	function pickCaptions(url: string | null) {
		if (url === null) setTextTrackVisibility(false);
		else void selectTextTrack(url);
		closeMenu();
	}

	// What is on screen now, kept current as Auto switches: YouTube shows "Auto (1080p)".
	let playingQuality = $state(0);
	let abrOn = $state(true);
	$effect(() => {
		const player = shakaPlayer;
		if (!player) return;
		const read = () => {
			const active = player.getVideoTracks().find((track) => track.active);
			playingQuality = active ? trackLabel(active) : 0;
			abrOn = player.getConfiguration().abr.enabled;
		};
		const events = ['adaptation', 'variantchanged', 'trackschanged'];
		for (const name of events) player.addEventListener(name, read);
		read();
		return () => {
			for (const name of events) player.removeEventListener(name, read);
		};
	});
	const autoText = $derived(
		playingQuality
			? `${$_('player.controls.auto')} (${playingQuality}p)`
			: $_('player.controls.auto')
	);
	const qualityLabel = $derived(
		shakaPlayer
			? abrOn
				? autoText
				: playingQuality
					? `${playingQuality}p`
					: $_('player.controls.auto')
			: ''
	);
	const speedLabel = $derived(`${playerElement?.playbackRate ?? $playerDefaultPlaybackSpeed}x`);
	const captionsOn = $derived($activeCaptionTrack !== null);
	const hasCaptions = $derived(!!data && data.video.captions.length > 0 && !live);

	// ---- keys

	function errorButtons(): HTMLElement[] {
		return Array.from(rootElement?.querySelectorAll<HTMLElement>('.player-error button') ?? []);
	}

	let revealKey: TvKey | null = null;

	function handleKey(event: KeyboardEvent, key: TvKey): boolean {
		// The scheduled screen has one button, moved to like any other screen's.
		if (!data || status === 'upcoming') return false;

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
			// An ended element is already paused: the countdown hears nothing from it.
			if (ending !== null) {
				cancelCountdown();
				showControls(true);
			}
			return true;
		}
		if (key === 'forward' || key === 'rewind') {
			if (ending !== null) cancelCountdown();
			seekBy(key === 'forward' ? 1 : -1, event.repeat);
			return true;
		}
		if (key === 'stop') return false;

		if (ending !== null) {
			if (key === 'left' || key === 'right') endChoice = key === 'left' ? 'play' : 'cancel';
			else if (key === 'ok' && !event.repeat) {
				const play = endChoice === 'play';
				cancelCountdown();
				if (play) void playNext();
				else {
					showControls(true);
					openDrawer();
				}
			}
			return key !== 'back';
		}

		if (menu) return false;

		// With the bar away, OK presses what the screen offers: the Skip button of a segment, or
		// the Undo of a skip. Up and Down from the bar reach the same button by focus.
		if (!controls && key === 'ok') {
			const offered = $skipOffer?.run ?? $playerNotice?.action?.run;
			if (offered) {
				if (!event.repeat) offered();
				return true;
			}
		}

		// A Shorts shelf: Up and Down turn the page, whatever the controls are doing.
		if (short && (key === 'up' || key === 'down')) {
			goShort(key === 'down' ? 1 : -1);
			return true;
		}

		// As on YouTube TV, the first press with the bar hidden only shows it; the ones after act.
		// Holding that key does not act either: its repeats are swallowed until it is released.
		const pressed =
			key === 'left' || key === 'right' || key === 'up' || key === 'down' || key === 'ok';
		if (!pressed) return false;
		if (event.repeat && revealKey === key) return true;
		if (!event.repeat) revealKey = null;
		if (!controls) {
			revealKey = key;
			showControls(true);
			return true;
		}

		// The controls are up: any key keeps them there a while longer.
		armHide();
		const active = document.activeElement as HTMLElement | null;
		// The bar is showing but focus is not on it (a video that has just started): keys act as
		// they do with the bar hidden, and Up, Down or OK take focus to the Play button.
		if (!controlsHas(active) && !drawer) {
			// A live has nowhere to seek: the arrows go to the buttons.
			if (!live && (key === 'left' || key === 'right')) {
				seekBy(key === 'right' ? 1 : -1, event.repeat);
				return true;
			}
			if (key === 'ok') {
				// Skip and Undo sit outside the bar: OK is theirs.
				if (active?.closest('.tv-skip, .tv-notice-action')) return false;
				if (!event.repeat) togglePlay();
				playButton?.focus({ preventScroll: true });
				return true;
			}
			if (key !== 'back') {
				playButton?.focus({ preventScroll: true });
				return true;
			}
		}
		if (drawer) {
			// One row of cards: Up is the way out, Down has nowhere to go.
			if (key === 'up') {
				closeDrawer();
				return true;
			}
			return key === 'down';
		}
		if (key === 'down' && active?.closest('.tv-buttons') && upNext.length > 0 && !short) {
			openDrawer();
			return true;
		}
		// The LIVE button stands at the side: it is not straight above the buttons, as the bar is.
		if (live && key === 'up' && active?.closest('.tv-buttons')) {
			rootElement?.querySelector<HTMLElement>('[data-tv-live]')?.focus({ preventScroll: true });
			return true;
		}
		if (live && key === 'down' && active?.dataset.tvLive !== undefined) {
			playButton?.focus({ preventScroll: true });
			return true;
		}
		if (active?.dataset.tvTimeline !== undefined) {
			if (key === 'left' || key === 'right') {
				seekBy(key === 'right' ? 1 : -1, event.repeat);
				return true;
			}
		}
		return false;
	}

	function back(): boolean {
		if (menu === 'comments' && replyTo) {
			closeReplies();
			return true;
		}
		if (menu) {
			leaveMenu();
			return true;
		}
		// A video that is over, or that cannot play, has nothing to go back to: one press leaves.
		if (ending !== null || playerElement?.ended || errorButtons().length > 0) return false;
		if (drawer) {
			closeDrawer();
			return true;
		}
		// Back with the bar up only puts it away; with it hidden, the page is left. A short has no
		// bar worth a press of its own: Back leaves it.
		if (controls && !short) {
			hideControls();
			return true;
		}
		return false;
	}

	let layer: HTMLElement | undefined = $state();
	$effect(() => {
		// The bar may already be up (a video starts paused): its focus stays on Play.
		if (status === 'ready')
			void tick().then(() => {
				if (!controls) rootElement?.focus({ preventScroll: true });
			});
	});

	const timeLabel = (seconds: number) => clockText(Math.max(0, seconds)) || '0:00';

	// The seek preview follows the target, kept inside the 1728 px of the bar.
	const previewTile = $derived(seekOffset !== 0 ? previewAt(previews, position) : undefined);
	const previewLeft = $derived(Math.round(Math.min(1728 - 160, Math.max(160, fraction * 1728))));
</script>

<!-- A comment in full, in pieces short enough for Down to scroll through a long one. -->
{#snippet fullComment(comment: Comment, root: boolean)}
	{#each commentChunks(comment.content) as chunk, part (part)}
		<button
			class="tv-menu-row tv-comment tv-comment-full"
			class:tv-comment-root={root}
			data-tv-first={root && part === 0 ? '' : undefined}
		>
			{#if part === 0}
				<span class="tv-comment-head"
					>{[comment.author, commentAge(comment.publishedText)].filter(Boolean).join(' · ')}</span
				>
			{/if}
			<span class="tv-comment-text">{chunk}</span>
		</button>
	{/each}
{/snippet}

<div
	class="tv-watch"
	class:tv-watch-short={short}
	bind:this={rootElement}
	tabindex="-1"
	data-tv-watch
>
	{#if status === 'ready' && data}
		<div class="tv-player-layer lrud-ignore" bind:this={layer}>
			{#if !away}{#key data.video.videoId}
					<Player
						bind:playerElement
						onShakaPlayer={(player) => {
							shakaPlayer = player;
							// The debug beacon (a TIZEN_DEBUG_BEACON build) reads the active variant from it.
							if ((window as unknown as { __tizenBeacon?: boolean }).__tizenBeacon)
								(window as unknown as { __tvShaka?: shaka.Player }).__tvShaka = player;
						}}
						bind:currentTime
						bind:userManualSeeking
						bind:showControls={showControlsBound}
						bind:segments
						holdControls={controls}
						notices={false}
						startAt={start.at}
						startHeld={start.held}
						onYouTubeEmbedChange={(shown) => {
							// The player taken down on leaving reports the frame gone: that is not a change back.
							if (!away) embedded = shown;
						}}
						{startPaused}
						isEmbed={true}
						onEnded={() => void ended()}
						{data}
					/>
				{/key}{/if}
		</div>

		{#if starting || (buffering && !paused)}<div class="tv-buffering">
				<span class="tv-spinner"></span>
			</div>{/if}

		{#if $playerNotice}
			<div class="tv-notice" class:tv-notice-raised={controls} role="status" data-tv-notice>
				<span>{$playerNotice.text}</span>
				{#if $playerNotice.action}
					{@const action = $playerNotice.action}
					<button class="tv-notice-action" onclick={() => action.run()}>{action.text}</button>
				{/if}
			</div>
		{/if}
		{#if $skipOffer}
			{@const offer = $skipOffer}
			<button
				class="tv-skip"
				class:tv-notice-raised={controls}
				data-tv-skip
				onclick={() => offer.run()}
			>
				{offer.label}
			</button>
		{/if}

		<div
			class="tv-controls"
			class:tv-controls-on={controls}
			class:tv-controls-ending={ending !== null}
			class:tv-controls-seeking={!!previewTile}
			class:tv-controls-drawer={drawer}
		>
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
						{#if seekOffset !== 0 && previewTile}
							<Preview tile={previewTile} label={timeLabel(position)} left={previewLeft} />
						{/if}
					</button>
					<div class="tv-times">
						<span
							>{timeLabel(position)}{#if chapter}<span class="tv-chapter-name"
									>&nbsp;· {chapter.title}</span
								>{/if}</span
						>
						<span>{timeLabel(total)}</span>
					</div>
				{:else}
					<div class="tv-live-row">
						<button class="tv-pill" class:tv-live-behind={behind} data-tv-live onclick={goLive}>
							<span class="tv-live-dot"></span>{$_('thumbnail.live')}
						</button>
					</div>
				{/if}

				<div class="tv-buttons">
					<div class="tv-buttons-side">
						{#if shakaPlayer && !live}
							<button class="tv-pill" onclick={() => openMenu('quality')}
								>{qualityLabel || $_('player.controls.quality')}</button
							>
						{/if}
						<button class="tv-pill" onclick={() => openMenu('speed')}>{speedLabel}</button>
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
							class="tv-circle"
							aria-label={$_('player.controls.back')}
							disabled={!canPrevious}
							onclick={playPrevious}
						>
							<Icon name="previous" size={44} />
						</button>
						{#if !live}
							<button class="tv-circle tv-circle-text" onclick={() => seekBy(-1, false)}
								>&minus;10</button
							>
						{/if}
						<button
							class="tv-circle tv-circle-main"
							bind:this={playButton}
							aria-label={paused ? $_('player.controls.play') : $_('player.controls.pause')}
							onclick={togglePlay}
						>
							<Icon name={paused ? 'play' : 'pause'} size={72} />
						</button>
						{#if !live}
							<button class="tv-circle tv-circle-text" onclick={() => seekBy(1, false)}>+10</button>
						{/if}
						<button
							class="tv-circle"
							aria-label={$_('tv.next')}
							disabled={!canNext}
							onclick={() => void playNext()}
						>
							<Icon name="next" size={44} />
						</button>
					</div>
					<div class="tv-buttons-side tv-buttons-end">
						{#if signedIn}
							<button
								class="tv-pill"
								class:tv-pill-on={liked}
								aria-label={liked ? $_('tv.unlike') : $_('tv.like')}
								onclick={() => void likeToggle()}
							>
								<Icon name={liked ? 'liked' : 'like'} size={40} />
							</button>
						{/if}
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
						<button class="tv-pill" aria-label={$_('tv.more')} onclick={() => openMenu('more')}>
							<Icon name="more" size={40} />
						</button>
						<!-- A short always goes on to the next one: there is nothing to switch. -->
						{#if !short}
							<button
								class="tv-pill"
								onclick={() =>
									playerAutoplayNextByDefaultStore.set(!$playerAutoplayNextByDefaultStore)}
							>
								{$playerAutoplayNextByDefaultStore ? $_('tv.autoplayOn') : $_('tv.autoplayOff')}
							</button>
						{/if}
					</div>
				</div>
			</div>

			<div class="tv-drawer-dim" class:tv-drawer-dim-on={drawer}></div>
			{#if upNext.length > 0 && !short}
				<div class="tv-drawer" class:tv-drawer-open={drawer}>
					<div class="tv-upnext-title">{$_('tv.upNext')}</div>
					<div class="tv-upnext">
						<div class="tv-upnext-track">
							{#each upNext as item (item.id)}
								<button
									class="tv-card tv-card-small"
									disabled={!drawer}
									onclick={() => openVideo(item.id, playlistId)}
								>
									<span class="tv-thumb">
										<Thumb src={item.thumb} className="tv-thumb-img" />
										{#if item.duration}<span class="tv-badge">{item.duration}</span>{/if}
										{#if item.progress > 0}<span class="tv-progress"
												><span style="width:{Math.round(item.progress * 100)}%"></span></span
											>{/if}
									</span>
									<span class="tv-card-title">{item.title}</span>
								</button>
							{/each}
						</div>
					</div>
				</div>
			{/if}
		</div>

		{#if hud && !controls}
			<div class="tv-hud">
				<div class="tv-hud-offset">
					{seekOffset > 0 ? '+' : seekOffset < 0 ? '−' : ''}{Math.abs(seekOffset)} s
				</div>
				<div class="tv-hud-bar">
					<span style="width:{fraction * 100}%"></span>
					{#if previewTile}<Preview
							tile={previewTile}
							label={timeLabel(position)}
							left={previewLeft}
						/>{/if}
				</div>
				<div class="tv-hud-time">{timeLabel(position)} / {timeLabel(total)}</div>
			</div>
		{/if}

		{#if menu === 'unsubscribe'}
			<Confirm
				title={$_('tv.unsubscribe')}
				note={$_('tv.unsubscribeFrom', { name: data.video.author })}
				action={$_('tv.unsubscribe')}
				onconfirm={() => {
					void toggleSubscribe();
					closeMenu();
				}}
				oncancel={leaveMenu}
			/>
		{:else if menu}
			<div
				class="tv-menu"
				class:tv-menu-wide={menu === 'description' || menu === 'comments'}
				data-tv-modal
			>
				{#if menu === 'captions'}
					<div class="tv-menu-title">{$_('player.controls.subtitles')}</div>
					<div class="tv-vframe tv-menu-frame">
						<div class="tv-vbody">
							<button
								class="tv-menu-row"
								class:tv-selected={$activeCaptionTrack === null}
								onclick={() => pickCaptions(null)}
							>
								<span>{$_('player.controls.off')}</span>
								{#if $activeCaptionTrack === null}<Icon name="check" size={36} />{/if}
							</button>
							{#each data.video.captions as track (track.url)}
								<button
									class="tv-menu-row"
									class:tv-selected={$activeCaptionTrack === track.url}
									onclick={() => pickCaptions(track.url)}
								>
									<span>{captionName(track, $locale, $_)}</span>
									{#if $activeCaptionTrack === track.url}<Icon name="check" size={36} />{/if}
								</button>
							{/each}
						</div>
					</div>
				{:else if menu === 'more'}
					<div class="tv-menu-title">{$_('tv.more')}</div>
					{#if signedIn}
						<button class="tv-menu-row" onclick={() => void saveLater()}>
							<span>{$_('tv.watchLater')}</span>
						</button>
						<button class="tv-menu-row" onclick={() => openMenu('save')}>
							<span>{$_('tv.addToPlaylist')}</span>
						</button>
					{/if}
					{#if signedIn && subscribed !== undefined}
						<button
							class="tv-menu-row"
							onclick={() => {
								if (subscribed) return openMenu('unsubscribe');
								void toggleSubscribe();
								closeMenu();
							}}
						>
							<span>{subscribed ? $_('tv.unsubscribe') : $_('tv.subscribe')}</span>
						</button>
					{/if}
					{#if data.video.authorId}
						<button class="tv-menu-row" onclick={openChannel}>
							<span>{$_('newUi.openChannel')}</span>
						</button>
					{/if}
					<button class="tv-menu-row" onclick={() => openMenu('description')}>
						<span>{$_('tv.description')}</span>
					</button>
					<button class="tv-menu-row" onclick={() => openMenu('comments')}>
						<span>{$_('tv.comments')}</span>
					</button>
				{:else if menu === 'speed'}
					<div class="tv-menu-title">{$_('player.controls.playbackSpeed')}</div>
					{#each SPEEDS as rate (rate)}
						<button
							class="tv-menu-row"
							class:tv-selected={speed === rate}
							onclick={() => pickSpeed(rate)}
						>
							<span>{rate}x</span>
							{#if speed === rate}<Icon name="check" size={36} />{/if}
						</button>
					{/each}
				{:else if menu === 'quality'}
					<div class="tv-menu-title">{$_('player.controls.quality')}</div>
					<button class="tv-menu-row" class:tv-selected={autoQuality} onclick={() => pickQuality()}>
						<span>{autoText}</span>
						{#if autoQuality}<Icon name="check" size={36} />{/if}
					</button>
					{#each qualities as [label, track] (label)}
						<button
							class="tv-menu-row"
							class:tv-selected={!autoQuality && activeQuality === label}
							onclick={() => pickQuality(track)}
						>
							<span>{label}p</span>
							{#if !autoQuality && activeQuality === label}<Icon name="check" size={36} />{/if}
						</button>
					{/each}
				{:else if menu === 'save'}
					<div class="tv-menu-title">{$_('tv.addToPlaylist')}</div>
					{#if playlistsFailed}
						<div class="tv-menu-note">{$_('tv.loadFailed')}</div>
						<button class="tv-menu-row" onclick={() => void loadPlaylists()}>
							<span>{$_('newUi.retry')}</span>
						</button>
					{:else if playlists === null}
						<div class="tv-menu-note"><span class="tv-spinner"></span></div>
					{:else if playlists.length === 0}
						<div class="tv-menu-note">{$_('player.noPlaylists')}</div>
					{:else}
						<div class="tv-vframe tv-menu-frame">
							<div class="tv-vbody">
								{#each playlists as list (list.playlistId)}
									<button class="tv-menu-row" onclick={() => void saveTo(list)}>
										<span>{list.title}</span>
									</button>
								{/each}
							</div>
						</div>
					{/if}
				{:else if menu === 'description'}
					<div class="tv-menu-title">{$_('tv.description')}</div>
					{#if data.video.detailsPending}
						<div class="tv-menu-note"><span class="tv-spinner"></span></div>
					{/if}
					<div class="tv-desc-stats">
						{[
							data.video.viewCount > 0
								? $_('tv.viewCount', { n: compactCount(data.video.viewCount) })
								: '',
							data.video.likeCount > 0
								? $_('tv.likeCount', { n: compactCount(data.video.likeCount) })
								: '',
							data.video.published > 0
								? localeFormat.ago(data.video.published, Date.now())
								: data.video.publishedText
						]
							.filter(Boolean)
							.join(' · ')}
					</div>
					<div class="tv-vframe tv-menu-frame tv-menu-frame-desc">
						<div class="tv-vbody">
							{#each descriptionLines as line, index (index)}
								<button class="tv-menu-row tv-desc-line" onclick={() => seekFromLine(line)}
									>{line}</button
								>
							{/each}
						</div>
					</div>
				{:else if menu === 'comments' && replyTo}
					<div class="tv-menu-title">
						{replyTo.replies || replyTo.getReplies ? $_('tv.repliesTitle') : $_('tv.comments')}
					</div>
					<div class="tv-vframe tv-menu-frame">
						<div class="tv-vbody">
							{@render fullComment(replyTo, true)}
							{#if repliesStatus === 'loading'}
								<div class="tv-menu-note"><span class="tv-spinner"></span></div>
							{:else if repliesStatus === 'error'}
								<div class="tv-menu-note">{$_('player.unableToLoadComments')}</div>
							{:else if repliesStatus === 'empty'}
								<div class="tv-menu-note">{$_('tv.noReplies')}</div>
							{:else}
								{#each replyList as reply, index (index)}
									{@render fullComment(reply, false)}
								{/each}
							{/if}
						</div>
					</div>
				{:else if menu === 'comments'}
					<div class="tv-menu-title">{$_('tv.comments')}</div>
					{#if commentsStatus === 'loading' || commentsStatus === 'idle'}
						<div class="tv-menu-note"><span class="tv-spinner"></span></div>
					{:else if commentsStatus === 'error'}
						<div class="tv-menu-note">{$_('player.unableToLoadComments')}</div>
					{:else if commentsStatus === 'empty'}
						<div class="tv-menu-note">{$_('tv.noComments')}</div>
					{:else}
						<div class="tv-vframe tv-menu-frame">
							<div class="tv-vbody">
								<button class="tv-menu-row tv-sort" onclick={toggleSort}>
									<span>{commentSort === 'top' ? $_('tv.sortTop') : $_('tv.sortNew')}</span>
								</button>
								{#each comments as comment, index (index)}
									<button
										class="tv-menu-row tv-comment"
										data-tv-first={index === 0 ? '' : undefined}
										onclick={() => void openReplies(comment, index)}
										onfocus={() => index >= comments.length - 3 && void nextComments()}
									>
										<span class="tv-comment-head"
											>{[comment.author, commentAge(comment.publishedText), replyText(comment)]
												.filter(Boolean)
												.join(' · ')}</span
										>
										<span class="tv-comment-text">{comment.content}</span>
									</button>
								{/each}
							</div>
						</div>
					{/if}
				{:else}
					<div class="tv-menu-title">{$_('player.chapters')}</div>
					<div class="tv-vframe tv-menu-frame">
						<div class="tv-vbody">
							{#each chapters as entry (entry.time)}
								<button
									class="tv-menu-row"
									class:tv-selected={chapter?.time === entry.time}
									onclick={() => seekTo(entry.time)}
								>
									<span class="tv-menu-time">{entry.timePretty}</span>
									<span>{entry.title}</span>
								</button>
							{/each}
						</div>
					</div>
				{/if}
			</div>
		{/if}

		{#if ending !== null && nextItem}
			<div class="tv-ending" data-tv-modal>
				<div class="tv-ending-thumb"><Thumb src={nextItem.thumb} className="tv-thumb-img" /></div>
				<div class="tv-ending-text">
					<div class="tv-muted">{$_('player.upNextIn', { count: ending })}</div>
					<div class="tv-ending-title">{nextItem.title}</div>
					<div class="tv-ending-choices">
						<span class="tv-ending-choice" class:tv-ending-choice-on={endChoice === 'play'}
							>{$_('player.playNow')}</span
						>
						<span class="tv-ending-choice" class:tv-ending-choice-on={endChoice === 'cancel'}
							>{$_('cancel')}</span
						>
					</div>
				</div>
			</div>
		{/if}
	{:else if status === 'upcoming' && data}
		{@const startsAt = startsAtMs(data.video)}
		<div class="tv-watch-status" data-tv-upcoming>
			<div class="tv-status">
				<div class="tv-watch-title">{data.video.title}</div>
				<div class="tv-status-text">
					{startsAt > Date.now() ? scheduledText(startsAt, $locale, $_) : $_('player.premiere')}
				</div>
				{#if data.video.authorId}
					<button class="tv-button" onclick={openChannel}>{$_('newUi.openChannel')}</button>
				{/if}
			</div>
		</div>
	{:else if status !== 'upcoming'}
		<div class="tv-watch-status">
			<Status state={status} onretry={() => load()} skeleton="spinner" />
		</div>
	{/if}
</div>
