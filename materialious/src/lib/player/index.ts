import { get } from 'svelte/store';
import type { VideoPlay } from '#lib/api/model';
import {
	playerAutoplayNextByDefaultStore,
	activeCaptionTrack,
	playerDefaultLanguage,
	playerDefaultQualityStore,
	playerPlaylistHistory,
	playerState,
	takeNextQueuedVideo,
	playlistSettingsStore,
	videoQueueStore
} from '#lib/store';
import { goto } from '$app/navigation';
import { resolveWatchPath } from '#lib/paths';
import { loadEntirePlaylist } from '#lib/playlist';
import { isAndroidTv } from '#lib/utils';
import { isItemFiltered } from '#lib/filtering/index';
import { _ } from '#lib/i18n/index';
import { nextInPlaylist, previousInPlaylist, shuffledNext } from './playlistStep';
import { sleepReached } from './sleepTimer';
import { startedVideos } from '#lib/upcoming';
import { watchPageVideo } from './watchPage';
import type shaka from 'shaka-player/dist/shaka-player.ui';
import ISO6391 from 'iso-639-1';

export const playbackRates = [
	0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75, 4
];
export const playerDoubleTapSeek = 10.0;

/**
 * The mini player takes the next video in its own box: the page under it stays.
 * False when nothing changed.
 */
async function openInMiniPlayer(videoId: string, playlistId: string | null): Promise<boolean> {
	const from = get(playerState);
	if (!from) return false;
	const fromId = from.data.video.videoId;
	if (videoId === fromId) {
		if (!from.playerElement) return false;
		from.playerElement.currentTime = 0;
		void from.playerElement.play()?.catch(() => {});
		return true;
	}

	let data;
	try {
		const { getWatchDetails } = await import('#lib/watch');
		data = await getWatchDetails(
			videoId,
			{ searchParams: new URLSearchParams(playlistId ? { playlist: playlistId } : {}) },
			{ comments: false }
		);
	} catch {
		const { addToast } = await import('#lib/components/Toast.svelte');
		addToast({ data: { text: get(_)('tv.loadFailed'), icon: 'error' } });
		return false;
	}
	// Closed, or changed by someone else, while the video was looked up.
	if (get(playerState)?.data.video.videoId !== fromId) return false;
	const onPage = watchPageVideo(location.pathname);
	if (onPage !== undefined) {
		// Another video was chosen meanwhile: it is the one that stays.
		if (onPage !== fromId) return onPage === videoId;
		// The viewer reopened this one's watch page: it has to follow.
		goto(resolveWatchPath(videoId, playlistId ?? undefined));
		return true;
	}
	if (playlistId) playerPlaylistHistory.update((history) => [videoId, ...history]);
	playerState.set({ data });
	return true;
}

function openVideo(
	videoId: string,
	playlistId: string | null,
	inMiniPlayer: boolean
): Promise<boolean> {
	if (inMiniPlayer) return openInMiniPlayer(videoId, playlistId);
	goto(resolveWatchPath(videoId, playlistId ?? undefined), { replace: isAndroidTv() });
	return Promise.resolve(true);
}

/** The playlist entry after `videoId`; undefined at the end of the list or when it cannot load. */
async function nextPlaylistVideoId(
	videoId: string,
	playlistId: string
): Promise<string | undefined> {
	let ids: string[];
	try {
		ids = (await loadEntirePlaylist(playlistId)).videos.map((value) => value.videoId);
	} catch {
		return undefined;
	}
	const settings = get(playlistSettingsStore)[playlistId];
	if (settings?.shuffle) return shuffledNext(ids, videoId);
	return nextInPlaylist(ids, videoId, settings?.loop ?? false);
}

/** Whether a video that ends has a queued or playlist entry to go on to. */
export async function playlistIsOver(videoId: string, playlistId: string | null): Promise<boolean> {
	if (!playlistId || get(videoQueueStore).length > 0) return false;
	return (await nextPlaylistVideoId(videoId, playlistId)) === undefined;
}

export async function goToPreviousVideo(playlistId: string | null, inMiniPlayer = false) {
	// Always the viewer asking: a sleep timer that ran out no longer holds the video back.
	sleepReached.set(false);
	const history = get(playerPlaylistHistory);
	const currentId = get(playerState)?.data.video.videoId ?? history[0];

	// In a playlist, previous is the entry before this one; shuffle has no order but the viewer's.
	if (playlistId && currentId && !get(playlistSettingsStore)[playlistId]?.shuffle) {
		let ids: string[] = [];
		try {
			ids = (await loadEntirePlaylist(playlistId)).videos.map((value) => value.videoId);
		} catch {
			// The viewing history below is the fallback.
		}
		if (ids.includes(currentId)) {
			const loop = get(playlistSettingsStore)[playlistId]?.loop ?? false;
			const target = previousInPlaylist(ids, currentId, loop);
			if (!target) return;
			if (!inMiniPlayer) playerState.set(undefined);
			await openVideo(target, playlistId, inMiniPlayer);
			return;
		}
	}

	const target = history[1];
	if (!target) return;
	// The video gone back to is put in front again as it opens.
	playerPlaylistHistory.set(history.slice(2));
	if (!inMiniPlayer) playerState.set(undefined);
	await openVideo(target, playlistId, inMiniPlayer);
}

/**
 * `force` is the user asking for the next video (Shift+N, lock screen): it ignores the autoplay
 * setting and the sleep timer. False when there is nothing to go to, and the player then stays as it is.
 */
export async function goToNextVideo(
	video: VideoPlay,
	playlistId: string | null,
	force = false,
	inMiniPlayer = false
): Promise<boolean> {
	// Asked for from a lock screen or headset, no key or touch reaches the page to say so.
	if (force) sleepReached.set(false);
	// The sleep timer ran out: nothing goes on by itself.
	const asleep = () => !force && get(sleepReached);
	if (asleep()) return false;

	const queuedVideo = takeNextQueuedVideo();
	if (queuedVideo) {
		if (!inMiniPlayer) playerState.set(undefined);
		const opened = await openVideo(queuedVideo.videoId, null, inMiniPlayer);
		if (!opened) videoQueueStore.update((queue) => [queuedVideo, ...queue]);
		return opened;
	}

	if (playlistId) {
		const target = await nextPlaylistVideoId(video.videoId, playlistId);
		if (asleep()) return false;
		if (target) {
			if (!inMiniPlayer) playerState.set(undefined);
			return openVideo(target, playlistId, inMiniPlayer);
		}
		// The list is over: only someone asking for more goes on to the recommendations.
		if (!force) return false;
	} else if (!force && !get(playerAutoplayNextByDefaultStore)) {
		return false;
	}

	const nextVideo = startedVideos(video.recommendedVideos).find((v) => !isItemFiltered(v));
	if (!nextVideo) return false;
	return openVideo(nextVideo.videoId, null, inMiniPlayer);
}

export function restoreQualityPreference(player: shaka.Player) {
	const numericValue = parseInt(get(playerDefaultQualityStore), 10);

	if (isNaN(numericValue)) {
		player.configure({ abr: { enabled: true } });
		return;
	}

	// Get video-only variant tracks
	const tracks = player.getVariantTracks().filter((t) => t.height !== null);

	// Sort by resolution descending
	const sortedTracks = tracks.sort((a, b) => (b.height as number) - (a.height as number));

	// Try exact match
	let selectedTrack = sortedTracks.find((t) => t.height === numericValue);

	// Try next best (lower than target)
	if (!selectedTrack) {
		selectedTrack = sortedTracks.find((t) => (t.height as number) < numericValue);
	}

	// Try next higher
	if (!selectedTrack) {
		selectedTrack = sortedTracks.find((t) => (t.height as number) > numericValue);
	}

	if (selectedTrack) {
		player.configure({ abr: { enabled: false } });
		player.selectVariantTrack(selectedTrack, true);
	} else {
		player.configure({ abr: { enabled: true } });
	}
}

export function restoreDefaultLanguage(player: shaka.Player) {
	if (!get(playerDefaultLanguage) || get(playerDefaultLanguage) === 'original') {
		const audioTracks = player.getAudioTracks();
		// A dubbed video names its own track "... original"; which one YouTube flags default follows the viewer's locale.
		const audioTrack =
			audioTracks.find(({ label }) => /original/i.test(label ?? '')) ??
			audioTracks.find(({ roles }) => roles.includes('main'));
		if (audioTrack !== undefined) {
			player.selectAudioTrack(audioTrack);
			return;
		}
	} else if (get(playerDefaultLanguage)) {
		const audioTracks = player.getAudioTracks();
		const langCode = ISO6391.getCode(get(playerDefaultLanguage));

		const audioTrack = audioTracks.find((audioTrack) => audioTrack.language.startsWith(langCode));

		if (audioTrack) {
			player.selectAudioTrack(audioTrack);
		}
	}
}

export async function toggleSubtitles() {
	// Loaded here, not at the top: every page imports this file, and the caption renderer
	// with its parser is only needed once a video is playing.
	const { selectTextTrack, setTextTrackVisibility } =
		await import('#lib/components/player/ClosedCaptions.svelte');
	const active = get(activeCaptionTrack);

	if (active !== null) {
		// Subtitles currently visible -> turn them off.
		setTextTrackVisibility(false);
		return;
	}

	// The caption controller restores the last track or selects the configured default.
	await selectTextTrack('');
}
