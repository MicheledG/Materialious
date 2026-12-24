// Local likes, as the native app has them: a Like feeds the recommendation profile and puts the
// video in a private "Liked videos" playlist, which the existing playlist sync carries to the
// other devices. Nothing is sent to YouTube.
import { get, writable } from 'svelte/store';
import {
	addPlaylistVideo,
	findPersonalPlaylistVideoEntries,
	getPersonalPlaylists,
	postPersonalPlaylist,
	removePlaylistVideo
} from '#lib/api/index';
import { isMaterialiousAccountActive, isYTBackend } from '#lib/backend';
import { recordLike } from '#lib/feed/engine/signals';
import { updateProfile } from '#lib/feed/profileStore';
import { invidiousAuthStore, rawMasterKeyStore } from '#lib/store';
import { LIKED_TITLE, findLiked } from '#lib/likedList';
import { loadEntirePlaylist } from '#lib/playlist';
import { watchLaterProvider } from '#lib/watchLaterList';

export function canLike(): boolean {
	return (
		(!!get(rawMasterKeyStore) && isMaterialiousAccountActive()) ||
		(!!get(invidiousAuthStore) && !isYTBackend())
	);
}

/** The ids in the Liked list, once loaded. */
export const likedIds = writable<Set<string>>(new Set());
let loaded: Promise<void> | undefined;

export function ensureLikedIds(): Promise<void> {
	if (!canLike()) return Promise.resolve();
	loaded ??= (async () => {
		const list = findLiked(await getPersonalPlaylists());
		if (!list) return;
		const playlist = await loadEntirePlaylist(list.playlistId);
		likedIds.set(new Set(playlist.videos.map((video) => video.videoId)));
	})().catch(() => {
		loaded = undefined;
	});
	return loaded;
}

async function likedList() {
	let list = findLiked(await getPersonalPlaylists());
	if (!list) {
		const provider = watchLaterProvider(
			!!get(rawMasterKeyStore) && isMaterialiousAccountActive(),
			!!get(invidiousAuthStore) && !isYTBackend()
		);
		if (!provider) return undefined;
		await postPersonalPlaylist(LIKED_TITLE, 'private', {}, provider);
		list = findLiked(await getPersonalPlaylists());
	}
	return list;
}

function mark(videoId: string, liked: boolean) {
	likedIds.update((ids) => {
		const next = new Set(ids);
		if (liked) next.add(videoId);
		else next.delete(videoId);
		return next;
	});
}

/** Likes or unlikes. Returns whether the video is liked afterwards. */
export async function toggleLike(video: {
	videoId: string;
	title: string;
	authorId?: string;
}): Promise<boolean> {
	await ensureLikedIds();
	const like = !get(likedIds).has(video.videoId);
	// The thumb answers the tap at once and goes back if the list could not be changed.
	mark(video.videoId, like);
	try {
		const list = await likedList();
		if (!list) throw new Error('no account for likes');
		if (!like) {
			for (const entry of await findPersonalPlaylistVideoEntries(list, video.videoId))
				await removePlaylistVideo(list.playlistId, entry.indexId);
			return false;
		}
		await addPlaylistVideo(list.playlistId, video.videoId);
	} catch (error) {
		mark(video.videoId, !like);
		throw error;
	}
	const channelId = video.authorId;
	if (channelId)
		updateProfile((p, now, device) =>
			recordLike(p, device, now, { channelId, title: video.title })
		);
	return true;
}
