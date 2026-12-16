import { get } from 'svelte/store';
import type { PlaylistPageVideo, VideoPlay } from '#lib/api/model';
import {
	playerAutoplayNextByDefaultStore,
	activeCaptionTrack,
	playerDefaultLanguage,
	playerDefaultQualityStore,
	playerPlaylistHistory,
	playerState,
	takeNextQueuedVideo,
	playlistSettingsStore
} from '#lib/store';
import { goto } from '$app/navigation';
import { resolveWatchPath } from '#lib/paths';
import { loadEntirePlaylist } from '#lib/playlist';
import { isAndroidTv, unsafeRandomItem } from '#lib/utils';
import { isItemFiltered } from '#lib/filtering/index';
import type shaka from 'shaka-player/dist/shaka-player.ui';
import ISO6391 from 'iso-639-1';

export const playbackRates = [
	0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75, 4
];
export const playerDoubleTapSeek = 10.0;

export function goToPreviousVideo(playlistId: string | null) {
	const previousVideos = get(playerPlaylistHistory);
	if (previousVideos.length > 1) {
		playerState.set(undefined);

		goto(resolveWatchPath(previousVideos[1], playlistId ?? undefined));
		delete previousVideos[1];
	}
}

/** `force` is the user asking for the next video (Shift+N, lock screen): it ignores the autoplay setting. */
export async function goToNextVideo(video: VideoPlay, playlistId: string | null, force = false) {
	const queuedVideo = takeNextQueuedVideo();
	if (queuedVideo) {
		playerState.set(undefined);
		goto(resolveWatchPath(queuedVideo.videoId), {
			replace: isAndroidTv()
		});
		return;
	}

	if (!playlistId) {
		if (force || get(playerAutoplayNextByDefaultStore)) {
			const nextVideo = video.recommendedVideos.find((v) => !isItemFiltered(v));
			if (nextVideo) {
				goto(resolveWatchPath(nextVideo.videoId), {
					replace: isAndroidTv()
				});
			}
		}
		return;
	}

	playerState.set(undefined);

	const playlist = await loadEntirePlaylist(playlistId);
	const playlistVideoIds = playlist.videos.map((value) => {
		return value.videoId;
	});

	let goToVideo: PlaylistPageVideo | undefined;

	const shufflePlaylist = get(playlistSettingsStore)[playlistId]?.shuffle ?? false;
	const loopPlaylist = get(playlistSettingsStore)[playlistId]?.loop ?? false;

	if (shufflePlaylist) {
		goToVideo = unsafeRandomItem(playlist.videos);
	} else {
		const currentVideoIndex = playlistVideoIds.indexOf(video.videoId);
		const newIndex = currentVideoIndex + 1;
		if (currentVideoIndex !== -1 && newIndex < playlistVideoIds.length) {
			goToVideo = playlist.videos[newIndex];
		} else if (loopPlaylist) {
			// Loop playlist on end
			goToVideo = playlist.videos[0];
		}
	}

	if (typeof goToVideo !== 'undefined') {
		goto(resolveWatchPath(goToVideo.videoId, playlistId), {
			replace: isAndroidTv()
		});
	}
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
