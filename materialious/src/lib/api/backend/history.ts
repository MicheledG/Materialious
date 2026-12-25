import { startupMarkOnce } from '#lib/startupTiming';
import { decryptWithMasterKey, encryptWithMasterKey, getRawKey, getSecureHash } from './encryption';
import type { VideoWatchHistory } from '../model';
import { getBestThumbnail } from '#lib/images';
import type { ThumbnailVideo } from '#lib/thumbnail';
import { backendFetch } from './request';

export async function updateWatchHistoryBackend(videoId: string, progress: number) {
	const rawKey = await getRawKey();
	if (!rawKey) return;

	const videoHash = await getSecureHash(videoId, rawKey);

	await backendFetch(`/api/user/history/${videoHash}`, {
		method: 'POST',
		body: JSON.stringify({
			watched: new Date(),
			progress
		})
	});
}

async function decryptWatchHistory(
	history: Record<string, string | number>
): Promise<VideoWatchHistory> {
	const author = (await decryptWithMasterKey(
		history.authorNonce as string,
		history.authorCipher as string
	)) as string;
	const authorId =
		history.authorIdNonce && history.authorIdCipher
			? ((await decryptWithMasterKey(
					history.authorIdNonce as string,
					history.authorIdCipher as string
				)) as string)
			: undefined;
	const title = (await decryptWithMasterKey(
		history.titleNonce as string,
		history.titleCipher as string
	)) as string;
	const thumbnail = (await decryptWithMasterKey(
		history.thumbnailNonce as string,
		history.thumbnailCipher as string
	)) as string;
	const videoId = (await decryptWithMasterKey(
		history.videoIdNonce as string,
		history.videoIdCipher as string
	)) as string;

	return {
		author,
		authorId,
		title,
		thumbnail,
		videoId,
		watched: new Date(history.watched),
		lengthSeconds: history.lengthSeconds as number,
		id: history.id as string,
		progress: history.progress as number,
		type: 'historyVideo'
	};
}

/** Where the position request spent its time: queued in the browser, at the server, or on the wire. */
function markRequestTiming(videoId: string): void {
	if (typeof performance === 'undefined') return;
	const entry = performance
		.getEntriesByType('resource')
		.filter((resource) => resource.name.includes('/api/user/history/'))
		.at(-1) as PerformanceResourceTiming | undefined;
	if (!entry) return;
	const ms = (value: number) => Math.round(value);
	startupMarkOnce(
		videoId,
		`history-net queued ${ms(entry.requestStart - entry.startTime)}ms, server ${ms(entry.responseStart - entry.requestStart)}ms, body ${ms(entry.responseEnd - entry.responseStart)}ms, ${entry.nextHopProtocol || 'unknown'}`
	);
}

export async function getVideoWatchHistoryBackend(
	videoId: string
): Promise<VideoWatchHistory | undefined> {
	// Marks per step show which one a slow position fetch is waiting on.
	startupMarkOnce(videoId, 'history-key-start');
	const rawKey = await getRawKey();
	startupMarkOnce(videoId, 'history-key');
	if (!rawKey) return;

	const videoHash = await getSecureHash(videoId, rawKey);
	startupMarkOnce(videoId, 'history-hash');

	const resp = await backendFetch(`/api/user/history/${videoHash}`, {
		method: 'GET'
	});
	startupMarkOnce(videoId, 'history-response');

	if (!resp.ok) return;

	const payload = await resp.json();
	// A resource entry exists once the body has been read.
	markRequestTiming(videoId);
	const decrypted = await decryptWatchHistory(payload);
	startupMarkOnce(videoId, 'history-decrypted');
	return decrypted;
}

export async function getWatchHistoryBackend(
	options: { page?: number; videoIds?: string[]; fetchOptions?: RequestInit } = {
		page: undefined,
		videoIds: undefined,
		fetchOptions: undefined
	}
): Promise<VideoWatchHistory[]> {
	const rawKey = await getRawKey();
	if (!rawKey) return [];

	const videoHashes: string[] = [];
	if (options.videoIds) {
		for (const videoId of options.videoIds) {
			videoHashes.push(await getSecureHash(videoId, rawKey));
		}
	}

	const params = new URLSearchParams();

	if (options.page) {
		params.set('page', options.page.toString());
	}

	if (options.videoIds && options.videoIds.length > 0) {
		params.set('videoHashes', videoHashes.join(','));
	}

	const resp = await backendFetch(`/api/user/history?${params.toString()}`, options.fetchOptions);
	// An empty answer would pass for the end of the history.
	if (!resp.ok) throw new Error(`History not read (${resp.status})`);

	const rawHistory = await resp.json();

	const history: VideoWatchHistory[] = [];

	for (const item of rawHistory) {
		history.push(await decryptWatchHistory(item));
	}

	return history;
}

export async function deleteWatchHistoryBackend() {
	const resp = await backendFetch('/api/user/history', { method: 'DELETE' });
	// A refusal must not look like an emptied history.
	if (!resp.ok) throw new Error(`History not deleted: ${resp.status}`);
}

export async function deleteWatchHistoryItemBackend(videoId: string) {
	const rawKey = await getRawKey();
	if (!rawKey) return;

	const videoHash = await getSecureHash(videoId, rawKey);

	const resp = await backendFetch(`/api/user/history/${videoHash}`, { method: 'DELETE' });
	if (!resp.ok) throw new Error(`History entry not deleted: ${resp.status}`);
}

export async function saveWatchHistoryBackend(video: ThumbnailVideo, progress: number = 0) {
	const rawKey = await getRawKey();
	if (!rawKey) return;

	const videoHash = await getSecureHash(video.videoId, rawKey);

	const title = await encryptWithMasterKey(video.title);
	const author = await encryptWithMasterKey(video.author);
	const authorId = video.authorId ? await encryptWithMasterKey(video.authorId) : undefined;
	const thumbnail = await encryptWithMasterKey(
		'videoThumbnails' in video ? getBestThumbnail(video.videoThumbnails) : video.thumbnail
	);
	const videoId = await encryptWithMasterKey(video.videoId);

	await backendFetch('/api/user/history', {
		method: 'POST',
		body: JSON.stringify({
			id: videoHash,
			watched: new Date(),
			progress: progress,
			title: {
				cipher: title?.cipher,
				nonce: title?.nonce
			},
			author: {
				cipher: author?.cipher,
				nonce: author?.nonce
			},
			...(authorId && {
				authorId: {
					cipher: authorId.cipher,
					nonce: authorId.nonce
				}
			}),
			thumbnail: {
				cipher: thumbnail?.cipher,
				nonce: thumbnail?.nonce
			},
			videoId: {
				cipher: videoId?.cipher,
				nonce: videoId?.nonce
			},
			lengthSeconds: video.lengthSeconds
		})
	});
}
