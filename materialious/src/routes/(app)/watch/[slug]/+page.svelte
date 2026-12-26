<script lang="ts">
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { getComments } from '#lib/api/index';
	import type { Captions, Comments, PlaylistPage, VideoPlay } from '#lib/api/model';
	import Transcript from '#lib/components/watch/Transcript.svelte';
	import { getBestThumbnail } from '#lib/images';
	import { letterCase } from '#lib/letterCasing';
	import { numberWithCommas } from '#lib/numbers';
	import {
		interfaceAutoExpandChapters,
		interfaceAutoExpandComments,
		interfaceWatchOnYouTubeButton,
		personalPlaylistsCacheStore,
		playerLoadingStore,
		playerMiniplayerEnabled,
		playerPlaylistHistory,
		playerState,
		playerTheatreModeByDefaultStore,
		playerFitScreenByDefaultStore,
		playerTheatreModeIsActive,
		playerIsInWindowFullscreen,
		playlistCacheStore,
		type PlayerState
	} from '#lib/store';
	import { onDestroy, tick, untrack } from 'svelte';
	import { Capacitor } from '@capacitor/core';
	import { Motion } from '@capacitor/motion';
	import { _, locale } from '#lib/i18n/index';
	import { get } from 'svelte/store';
	import Author from '#lib/components/Author.svelte';
	import Description from '#lib/components/watch/Description.svelte';
	import LikesDislikes from '#lib/components/watch/LikesDislikes.svelte';
	import Comment from '#lib/components/watch/Comment.svelte';
	import { expandSummery } from '#lib/utils';
	import { humanizeSeconds, relativeTimestamp } from '#lib/time';
	import { getWatchDetails } from '#lib/watch';
	import { readyToPlay, startsAtMs } from '#lib/upcoming';
	import { sleepTimer } from '#lib/player/appSleepTimer';
	import { mergeWatchDetails } from '#lib/watchDetails';
	import { page } from '$app/state';
	import Share from '#lib/components/Share.svelte';
	import Playlist from '#lib/components/watch/Playlist.svelte';
	import Related from '#lib/components/watch/Related.svelte';
	import PlaylistManager from '#lib/components/PlaylistManager.svelte';
	import PageLoading from '#lib/components/PageLoading.svelte';
	import Download from '#lib/components/watch/Download.svelte';
	import SleepTimer from '#lib/components/watch/SleepTimer.svelte';
	import { sleepTimerShakeToReset } from '#lib/stores/player';
	import { getPlatform } from '#lib/platform.ts';
	import { newInterfaceActive } from '#lib/newui/state';
	import Lazy from '#lib/newui/Lazy.svelte';

	let { data = $bindable() }: { data: any } = $props();

	let playerElement: HTMLMediaElement | undefined = $state();
	let loaded = $state(false);

	let comments: Comments | null = $state(null);
	let commentsFailed = $state(false);
	let commentSort: 'top' | 'new' = $state('top');
	let returnYTDislikes: Promise<any> | null = $state(null);

	if (getPlatform() !== 'android')
		playerTheatreModeIsActive.set(get(playerTheatreModeByDefaultStore));
	else playerTheatreModeIsActive.set(false);

	const videoId = $derived(data.video?.videoId);
	$effect(() => {
		if (!videoId || Capacitor.getPlatform() === 'android') {
			return;
		}

		// Apply defaults once per video, without reacting to manual mode changes.
		untrack(() => {
			if (get(playerFitScreenByDefaultStore)) {
				playerIsInWindowFullscreen.set(true);
			}
		});
	});

	const showAndroidSleepTimerOptions = getPlatform() === 'android';
	const shakeAcceleration = 13; // m/s² without gravity
	const shakeWindowMs = 500;
	const shakeCooldownMs = 1_000;

	// The timer itself outlives the page (player/appSleepTimer.ts); this is its countdown.
	const pauseTimerEndsAt = $derived($sleepTimer?.endsAt ?? 0);
	let pauseTimerRemaining: number = $state(0);
	let pauseTimerDialog: HTMLDialogElement | undefined = $state();

	$effect(() => {
		const endsAt = pauseTimerEndsAt;
		const update = () =>
			(pauseTimerRemaining = endsAt ? Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)) : 0);
		update();
		if (!endsAt) return;
		const interval = setInterval(update, 1000);
		return () => clearInterval(interval);
	});

	const pauseTimerActive = $derived(pauseTimerEndsAt > 0);
	const canSetPauseTimer = $derived(
		Number.isFinite(data.video?.lengthSeconds) &&
			data.video.lengthSeconds > 0 &&
			!data.video.liveNow &&
			!data.video.premium &&
			!data.video.isUpcoming
	);

	$effect(() => {
		if (!showAndroidSleepTimerOptions || !$sleepTimerShakeToReset || !pauseTimerActive) return;

		let disposed = false;
		let listener: Awaited<ReturnType<typeof Motion.addListener>> | undefined;
		let lastPeak: { x: number; y: number; z: number; at: number } | undefined;
		let lastReset = -Infinity;

		void Motion.addListener('accel', ({ acceleration }) => {
			if (disposed || !acceleration || Date.now() >= pauseTimerEndsAt) return;
			const { x, y, z } = acceleration;
			if (x == null || y == null || z == null || Math.hypot(x, y, z) < shakeAcceleration) return;

			const now = performance.now();
			if (now - lastReset < shakeCooldownMs) return;

			const previous = lastPeak;
			lastPeak = { x, y, z, at: now };
			// A shake has two strong movements in opposite directions.
			if (
				!previous ||
				now - previous.at > shakeWindowMs ||
				x * previous.x + y * previous.y + z * previous.z >= 0
			)
				return;

			lastPeak = undefined;
			lastReset = now;
			if ($sleepTimer) sleepTimer.start($sleepTimer.duration);
		})
			.then((handle) => {
				if (disposed) return handle.remove();
				listener = handle;
			})
			.catch((error) => console.warn('Sleep timer motion listener unavailable', error));

		return () => {
			disposed = true;
			void listener?.remove();
		};
	});

	let showTranscript = $state(false);

	let playerCurrentTime: number = $state(0);

	// A scheduled video shows its start in place of the player, and is asked about
	// until it has streams.
	const UPCOMING_POLL_MS = 60_000;
	let premiereTime = $state('');
	let premiereUpdateInterval: ReturnType<typeof setInterval> | undefined;
	let checkingStart = false;
	let left = false;

	function tellStart() {
		const at = startsAtMs(data.video);
		premiereTime = at > Date.now() ? relativeTimestamp(at) : '';
	}

	async function checkStart() {
		if (checkingStart) return;
		checkingStart = true;
		try {
			// The player's data too: the page alone has no streams to play.
			const { video, content } = await getWatchDetails(data.video.videoId, page.url, {
				comments: false
			});
			if (left) return;
			// Started, but the streams are not there yet: the placeholder stays.
			if (!video.isUpcoming && !video.premium && !readyToPlay(video)) return;
			data = { ...data, video, content };
			tellStart();
			if (video.isUpcoming) return;
			clearInterval(premiereUpdateInterval);
			if (!video.premium) playerState.set({ data });
		} catch {
			// The next round asks again.
		} finally {
			checkingStart = false;
		}
	}

	async function load(state: PlayerState) {
		playerElement = state.playerElement;

		if (data.playlistId) {
			await goToCurrentPlaylistItem();
			if ($playerPlaylistHistory[0] !== data.video.videoId)
				playerPlaylistHistory.set([data.video.videoId, ...$playerPlaylistHistory]);
		}

		if ($interfaceAutoExpandChapters) {
			expandSummery('chapter-section');
		}

		if (playerElement) {
			playerElement.addEventListener('timeupdate', () => {
				if (!playerElement) return;
				playerCurrentTime = playerElement.currentTime;
			});
		}
	}

	/**
	 * Replaces the video the page and the player hold with `update` of it, as a new
	 * object: the player and the page read it from props, and a field written into
	 * the old object is not seen.
	 */
	function commitVideo(update: (current: VideoPlay) => VideoPlay, content?: typeof data.content) {
		const held = $playerState;
		const holding = held && held.data.video.videoId === data.video?.videoId;
		const video = update(holding ? held.data.video : data.video);
		data = { ...data, video, ...(content ? { content } : {}) };
		if (holding) {
			playerState.set({
				...held,
				data: { ...held.data, video, ...(content ? { content } : {}) }
			});
		}
	}

	const playerStream = data.streamed.player;
	const pageStream = data.streamed.page;

	let loadFailed = $state(false);
	const retryLoad = () => void goto(page.url.href, { replace: true, refreshAll: true });

	pageStream?.then(undefined, () => {
		loadFailed = true;
		playerLoadingStore.set(false);
		// A video left playing from before must not sit over the message.
		if ($playerState && $playerState.data.video.videoId !== page.params.slug)
			playerState.set(undefined);
	});

	pageStream?.then(
		(pageResult: any) => {
			data = pageResult;
			loaded = true;
			playerLoadingStore.set(true);

			data.streamed.comments?.then(
				(streamedComments: Comments) => {
					comments = streamedComments;
				},
				() => (commentsFailed = true)
			);

			// A video that started from its plain streams alone gets its title, channel,
			// description and recommendations here, without touching what the player holds.
			data.streamed.details?.then((details: { video: VideoPlay; content: typeof data.content }) => {
				if (data.video?.videoId !== details.video.videoId) return;
				commitVideo((current) => mergeWatchDetails(current, details.video), details.content);
			});

			if (data.video?.isUpcoming && !left) {
				// A video left playing from before must not sit over the placeholder.
				if ($playerState && $playerState.data.video.videoId !== data.video.videoId)
					playerState.set(undefined);
				tellStart();
				premiereUpdateInterval = setInterval(checkStart, UPCOMING_POLL_MS);
			}
		},
		() => {}
	);

	playerStream
		?.then(async (playerResult: any) => {
			if (!data.video) {
				try {
					await pageStream;
				} catch {
					// Page failed to load, there is nothing to play.
				}
			}

			if (data.video && playerResult.playerData) {
				data.video.dashUrl = playerResult.playerData.dashUrl ?? data.video.dashUrl;
				data.video.adaptiveFormats = playerResult.playerData.adaptiveFormats;
				data.video.captions = playerResult.playerData.captions;
				data.video.hlsUrl = playerResult.playerData.hlsUrl ?? data.video.hlsUrl;
				data.video.ytjs = playerResult.playerData.ytjs ?? data.video.ytjs;
				data.video.plain = playerResult.playerData.plain;
				data.video.audioLanguage = playerResult.playerData.audioLanguage;
				// A plain video's captions follow the stream (they wait for a playback token).
				const lateFor = data.video.videoId;
				void playerResult.playerData.captionsReady?.then((captions: Captions[]) => {
					if (data.video?.videoId === lateFor) commitVideo((current) => ({ ...current, captions }));
				});
			}

			if (playerResult.personalPlaylists) {
				playerResult.personalPlaylists
					.then((streamPlaylists: PlaylistPage[]) => {
						personalPlaylistsCacheStore.set(streamPlaylists);
					})
					.catch(() => {
						// Personal playlists are not required to play the video.
					});
			}

			returnYTDislikes = playerResult.returnYTDislikes;

			if (
				data.video &&
				!data.video.isUpcoming &&
				!data.video.premium &&
				(!$playerState || $playerState.data.video.videoId !== data.video.videoId)
			) {
				playerLoadingStore.set(false);
				playerState.set({
					data: data
				});
			} else {
				playerLoadingStore.set(false);
			}

			if (data.video && !data.video.playbackUnavailable) {
				if ($playerState?.playerElement) {
					load($playerState);
				} else {
					let loadedPlayer = false;
					playerState.subscribe(async (updatedPlayerState) => {
						if (!updatedPlayerState?.playerElement || loadedPlayer) {
							return;
						}
						loadedPlayer = true;

						await load(updatedPlayerState);
					});
				}
			}
		})
		.catch(async (error: unknown) => {
			// A failed player-data request must not take down the page. Fall back to
			// the page data so the player can surface the playback failure itself.
			console.error('Failed to load player data:', error);

			if (!data.video) {
				try {
					await pageStream;
				} catch {
					// Page failed to load, there is nothing to play.
				}
			}

			playerLoadingStore.set(false);

			if (
				data.video &&
				!data.video.isUpcoming &&
				!data.video.premium &&
				(!$playerState || $playerState.data.video.videoId !== data.video.videoId)
			) {
				playerState.set({
					data: data
				});
			}
		});

	$effect(() => {
		if ($interfaceAutoExpandComments && comments) {
			expandSummery('comment-section');
		}
	});

	onDestroy(() => {
		// Reset title when page left.
		document.title = 'Materialious';

		left = true;
		clearInterval(premiereUpdateInterval);

		if (
			!playerElement ||
			// A paused video still goes to the mini player, as on YouTube.
			playerElement.ended ||
			playerElement.currentTime === 0 ||
			playerElement.readyState <= 2 ||
			!$playerMiniplayerEnabled
		) {
			playerState.set(undefined);
		}

		playerLoadingStore.set(false);
		playerTheatreModeIsActive.set(false);
	});

	async function goToCurrentPlaylistItem() {
		await tick();
		const playlistCurrentVideo = document.getElementById(data.video.videoId);
		const playlistScrollable = document.getElementById('playlist');

		if (playlistCurrentVideo && playlistScrollable) {
			playlistScrollable.scrollTop =
				playlistCurrentVideo.offsetTop - playlistScrollable.offsetTop - 200;
		}
	}

	/** The first page again, when it could not be read. */
	async function retryComments() {
		const id = data.video.videoId;
		commentsFailed = false;
		try {
			const found = await getComments(id, { sort_by: commentSort });
			if (id === data.video.videoId) comments = found;
		} catch {
			if (id === data.video.videoId) commentsFailed = true;
		}
	}

	/** The next page of the comments; one that does not arrive is the caller's to offer again. */
	async function loadMoreComments() {
		// Another order may replace the list while this page is on its way.
		const list = comments;
		if (!list) return;

		let more: Comments;
		if (list.getContinuation) {
			more = await list.getContinuation();
		} else if (list.continuation) {
			more = await getComments(data.video.videoId, {
				continuation: list.continuation,
				sort_by: commentSort
			});
		} else {
			return;
		}
		if (list !== comments) return;

		// A page with nothing in it is the end, whatever token it carries.
		const over = more.comments.length === 0;
		list.continuation = over ? undefined : more.continuation;
		list.getContinuation = over ? undefined : more.getContinuation;
		list.comments = [...list.comments, ...more.comments];
	}

	async function reloadComments(sort: 'top' | 'new') {
		const before = commentSort;
		commentSort = sort;
		try {
			const newComments = await getComments(data.video.videoId, { sort_by: sort });
			if (commentSort === sort) comments = newComments;
		} catch {
			// The order on screen stays, and so does its name.
			if (commentSort === sort) commentSort = before;
		}
	}

	function toggleTheatreMode() {
		playerTheatreModeIsActive.set(!$playerTheatreModeIsActive);
	}

	function addPauseTimer(seconds: number) {
		const remaining = Math.max(0, (pauseTimerEndsAt - Date.now()) / 1000);
		sleepTimer.start(remaining + seconds, remaining > 0 ? $sleepTimer!.duration : seconds);
	}

	const disablePauseTimer = () => sleepTimer.stop();
</script>

<svelte:head>
	{#if loaded}
		<title>{data.video.title}</title>
	{/if}
</svelte:head>

{#if loadFailed && $newInterfaceActive}
	<Lazy
		load={import.meta.env.TIZEN_BUILD ? undefined : () => import('#lib/newui/LoadError.svelte')}
	/>
{:else if loadFailed}
	<article class="border padding center-align" role="alert">
		<p>{$_('newUi.loadFailed')}</p>
		<button onclick={retryLoad}>{$_('player.retry')}</button>
	</article>
{:else if !loaded}
	<PageLoading />
{:else if !data.video.playbackUnavailable && $newInterfaceActive}
	<Lazy
		load={import.meta.env.TIZEN_BUILD
			? undefined
			: () => import('#lib/newui/watch/WatchChrome.svelte')}
		video={data.video}
		content={data.content}
		playlistId={data.playlistId}
		{comments}
		{commentsFailed}
		onRetryComments={retryComments}
		{commentSort}
		{returnYTDislikes}
		{playerElement}
		{playerCurrentTime}
		placeholder={data.video.premium
			? { text: $_('premium') }
			: data.video.isUpcoming
				? { text: $_('player.premiere'), time: premiereTime }
				: null}
		{showTranscript}
		onToggleTranscript={() => (
			(showTranscript = !showTranscript),
			playerTheatreModeIsActive.set(false)
		)}
		onToggleTheatre={toggleTheatreMode}
		onSeek={(time: number) => {
			if (playerElement) playerElement.currentTime = time;
		}}
		onSortComments={reloadComments}
		onLoadMoreComments={loadMoreComments}
		sleepTimer={{
			available: canSetPauseTimer,
			remaining: pauseTimerRemaining,
			showAndroidOptions: showAndroidSleepTimerOptions,
			add: addPauseTimer,
			disable: disablePauseTimer
		}}
	/>
{:else if !data.video.playbackUnavailable}
	<div class="grid no-padding">
		<div
			class={`watch-info s12 m12 l${$playerTheatreModeIsActive || $playerIsInWindowFullscreen ? '12' : '9'}`}
		>
			<div style="display: flex;justify-content: center;">
				{#if data.video.premium}
					<article class="video-placeholder">
						<p>{$_('premium')}</p>
					</article>
					<div class="space"></div>
				{:else if data.video.isUpcoming}
					<article class="video-placeholder">
						<p>{$_('player.premiere')}</p>
						<h6 class="no-margin no-padding">
							{premiereTime}
						</h6>
					</article>
					<div class="space"></div>
				{/if}
			</div>

			<h5 class="no-margin">{letterCase(data.video.title)}</h5>

			<div class="video-meta">
				<div class="video-author">
					{#if !data.video.detailsPending}
						<Author channel={data.video} />
					{/if}
				</div>
				<div class="video-actions">
					<div class="video-actions-row">
						<div class="video-likes">
							{#if !data.video.detailsPending}
								<LikesDislikes video={data.video} {returnYTDislikes} />
							{/if}
						</div>

						<div class="video-buttons">
							<button
								onclick={toggleTheatreMode}
								class="m l"
								class:surface-container-highest={!$playerTheatreModeIsActive}
							>
								<i>width_wide</i>
								<div class="tooltip">{$_('player.theatreMode')}</div>
							</button>
							{#if canSetPauseTimer || pauseTimerRemaining > 0}
								<button
									onclick={() => pauseTimerDialog?.showModal()}
									aria-label={$_('player.pauseTimer')}
									aria-haspopup="dialog"
									class:primary={pauseTimerRemaining > 0}
									class:surface-container-highest={pauseTimerRemaining === 0}
								>
									<i aria-hidden="true">snooze</i>
									{#if pauseTimerRemaining > 0}
										<span class="small-text">{humanizeSeconds(pauseTimerRemaining, $locale)}</span>
									{/if}
									<div class="tooltip">{$_('player.pauseTimer')}</div>
								</button>
							{/if}
							<button
								onclick={() => (
									(showTranscript = !showTranscript),
									playerTheatreModeIsActive.set(false)
								)}
								class:surface-container-highest={!showTranscript}
							>
								<i>description</i>
								<div class="tooltip">
									{$_('transcript')}
								</div>
							</button>
							<Share
								includePromptText={$_('player.share.includeTimestamp')}
								shares={[
									{
										type: 'materialious',
										path: resolve('/(app)/watch/[slug]', { slug: data.video.videoId }),
										param: {
											key: 'time',
											value: () => Math.round(playerCurrentTime)
										}
									},
									{
										type: 'invidious',
										path: `/watch?v=${data.video.videoId}`,
										param: {
											key: 't',
											value: () => Math.round(playerCurrentTime)
										}
									},
									{
										type: 'invidious redirect',
										path: `/watch?v=${data.video.videoId}`,
										param: {
											key: 't',
											value: () => Math.round(playerCurrentTime)
										}
									},
									{
										type: 'youtube',
										path: `/watch?v=${data.video.videoId}`,
										param: {
											key: 't',
											value: () => Math.round(playerCurrentTime)
										}
									}
								]}
								iconOnly={true}
								style="margin: 0;"
							/>
							<Download video={data.video} />

							<PlaylistManager mode="toggle" videoId={data.video.videoId} />

							{#if $interfaceWatchOnYouTubeButton}
								<button
									class="surface-container-highest"
									onclick={() =>
										window.open(
											`https://www.youtube.com/watch?v=${data.video.videoId}`,
											'_blank',
											'noopener,noreferrer'
										)}
								>
									<i>open_in_new</i>
									<div class="tooltip">{$_('player.watchOnYouTube')}</div>
								</button>
							{/if}
						</div>
					</div>
				</div>
			</div>

			{#if !data.video.detailsPending}
				<article class="border">
					<Description video={data.video} description={data.content.description} />
				</article>
			{/if}

			{#if data.content.timestamps.length > 0}
				<article class="border">
					<details>
						<summary id="chapter-section" class="bold none">
							<nav>
								<div class="max">
									<p>{$_('player.chapters')}</p>
								</div>
							</nav>
						</summary>
						<div class="space"></div>
						<div class="chapter-list" id="chapters">
							<ul class="list">
								{#each data.content.timestamps as timestamp (timestamp)}
									<li>
										<img
											class="round large"
											loading="lazy"
											src={getBestThumbnail(data.video.videoThumbnails) as string}
											alt="Thumbnail for current video"
											role="presentation"
											onclick={() => {
												if (playerElement) playerElement.currentTime = timestamp.time;
											}}
										/>
										<div
											role="presentation"
											onclick={() => {
												if (playerElement) playerElement.currentTime = timestamp.time;
											}}
											class="max"
											style="white-space: pre-line; overflow-wrap: break-word;"
										>
											<p style="margin: 0;">{timestamp.title}</p>
											<span
												class:primary={playerCurrentTime >= timestamp.time &&
													(playerCurrentTime <= timestamp.endTime || timestamp.endTime === -1)}
												class="chip no-margin">{timestamp.timePretty}</span
											>
										</div>
										<Share
											shares={[
												{
													type: 'materialious',
													path: `${resolve('/(app)/watch/[slug]', { slug: data.video.videoId })}?time=${Math.round(timestamp.time)}`
												},
												{
													type: 'invidious',
													path: `/watch?v=${data.video.videoId}&t=${Math.round(timestamp.time)}`
												},
												{
													type: 'invidious redirect',
													path: `/watch?v=${data.video.videoId}&t=${Math.round(timestamp.time)}`
												},
												{
													type: 'youtube',
													path: `/watch?v=${data.video.videoId}&t=${Math.round(timestamp.time)}`
												}
											]}
											iconOnly={true}
										/>
									</li>
								{/each}
							</ul>
						</div>
					</details>
				</article>
			{/if}
		</div>

		<!-- Its own grid item: on a tablet in portrait the related videos sit between the description and the comments, as on YouTube. -->
		<div
			class={`watch-comments s12 m12 l${$playerTheatreModeIsActive || $playerIsInWindowFullscreen ? '12' : '9'}`}
		>
			{#if comments && comments.comments.length === 0}
				<article class="border">
					<nav>
						<div class="max">0 {$_('comments')}</div>
					</nav>
				</article>
			{:else if commentsFailed}
				<article class="border padding center-align" role="alert">
					<p>{$_('player.unableToLoadComments')}</p>
					<button onclick={retryComments}>{$_('player.retry')}</button>
				</article>
			{:else if comments}
				<article class="border">
					<details>
						<summary id="comment-section" class="none bold">
							<nav>
								<div class="max">{numberWithCommas(comments.commentCount)} {$_('comments')}</div>
							</nav>
						</summary>

						<div class="space"></div>

						<button class="surface-container-highest small" style="margin-bottom: 12px;">
							<i>sort</i>
							<span
								>{$_('commentSortBy')}: {commentSort === 'top'
									? $_('commentSortTop')
									: $_('commentSortNewest')}</span
							>
							<menu class="no-wrap" id="comment-sort" data-ui="#comment-sort">
								<li
									role="presentation"
									data-ui="#comment-sort"
									onclick={() => reloadComments('top')}
								>
									{$_('commentSortTop')}
								</li>
								<li
									role="presentation"
									data-ui="#comment-sort"
									onclick={() => reloadComments('new')}
								>
									{$_('commentSortNewest')}
								</li>
							</menu>
						</button>

						<div class="comment-list">
							{#each comments.comments as comment (comment)}
								<Comment
									{comment}
									videoId={data.video.videoId}
									onTimestampClick={(time) => {
										if (playerElement) playerElement.currentTime = time;
									}}
								/>
							{/each}
							{#if comments.continuation}
								<div class="space"></div>
								<button onclick={loadMoreComments} class="secondary">
									<i>read_more</i>
									<span>{$_('loadMore')}</span>
								</button>
							{/if}
						</div>
					</details>
				</article>
			{/if}
		</div>
		{#if !$playerTheatreModeIsActive && !$playerIsInWindowFullscreen}
			<div class="watch-related s12 m12 l3 recommended">
				{#if showTranscript}
					{#key data.video.videoId}
						<Transcript
							video={data.video}
							{playerElement}
							onSeek={(time) => {
								if (playerElement) playerElement.currentTime = time;
							}}
						/>
					{/key}
				{/if}
				{#if data.playlistId && data.playlistId in $playlistCacheStore}
					<Playlist video={data.video} playlist={$playlistCacheStore[data.playlistId]} />
				{:else if data.video.recommendedVideos}
					{#key data.video.videoId}
						<Related video={data.video} />
					{/key}
				{/if}
			</div>
		{/if}
	</div>

	{#if canSetPauseTimer || pauseTimerRemaining > 0}
		<SleepTimer
			bind:dialog={pauseTimerDialog}
			showAndroidOptions={showAndroidSleepTimerOptions}
			videoDuration={data.video.lengthSeconds}
			{pauseTimerRemaining}
			{addPauseTimer}
			{disablePauseTimer}
		/>
	{/if}
{/if}

<style>
	.chapter-list,
	.comment-list {
		overflow-y: scroll;
		overflow-x: hidden;
	}

	.chapter-list {
		max-height: 300px;
	}

	.comment-list {
		max-height: 600px;
	}

	.recommended {
		margin-top: calc(var(--video-player-height) * -1);
	}

	/* Related videos: a column beside the player from 993 px (the grid's large breakpoint); a grid
	   of two columns between the description and the comments on a tablet in portrait (600 to 992
	   px); after the comments on a phone. Placed explicitly at the large size so the column spans
	   the info and the comments rows. */
	@media (min-width: 993px) {
		.watch-info {
			grid-column: 1 / span 9;
			grid-row: 1;
		}

		.watch-info:global(.l12),
		.watch-comments:global(.l12) {
			grid-column: 1 / -1;
		}

		.watch-comments {
			grid-column: 1 / span 9;
			grid-row: 2;
		}

		.watch-related {
			grid-column: 10 / span 3;
			grid-row: 1 / span 2;
		}
	}

	@media (min-width: 600px) and (max-width: 992px) {
		.watch-comments {
			order: 2;
		}

		.watch-related {
			order: 1;
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 0.75rem;
			align-content: start;
		}

		.watch-related > :global(*:not(article)) {
			grid-column: 1 / -1;
		}

		.watch-related > :global(article) {
			margin: 0;
		}
	}

	/* Author and actions share a line when they fit; otherwise the actions
	   wrap below the author instead of overflowing into the sidebar. */
	.video-meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.5rem 1rem;
		margin-block: 0.5rem;
	}

	.video-author {
		display: flex;
		align-items: center;
		min-width: 0;
	}

	.video-actions {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		max-width: 100%;
		min-width: 0;
	}

	.video-placeholder {
		height: 50vh;
	}

	.video-actions-row,
	.video-buttons {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		max-width: 100%;
		min-width: 0;
	}

	.video-actions-row {
		padding-block: 0.3em;
	}

	/* Spacing comes from `gap`; buttons from child components (LikesDislikes,
	   Share, Download, PlaylistManager) carry their own margins, so reset them all here. */
	.video-likes > :global(button),
	.video-buttons > :global(button) {
		margin: 0;
		flex-shrink: 0;
	}

	/* Small screens: likes/dislikes get their own line, and the other actions
	   fill the row below it, shrinking (smaller padding, tighter gap) so every
	   action stays visible on one line. */
	@media screen and (max-width: 600px) {
		.video-actions,
		.video-actions-row,
		.video-buttons {
			width: 100%;
		}

		.video-buttons {
			flex-wrap: nowrap;
			gap: 0.25rem;
		}

		.video-buttons > :global(button) {
			flex: 1 1 auto;
			min-inline-size: 0;
			padding-inline: 0.5rem;
		}
	}

	@media screen and (max-width: 400px) {
		.video-buttons {
			gap: 0.125rem;
		}

		.video-buttons > :global(button) {
			padding-inline: 0.25rem;
		}
	}

	@media only screen and (max-width: 993px) {
		.recommended {
			margin-top: 0;
		}
	}
</style>
