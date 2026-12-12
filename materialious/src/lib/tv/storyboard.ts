// Seek previews for the TV player: the storyboard sheets of the video, read as the
// web timeline reads them (a WebVTT from the instance, or sheets built from a
// YouTube.js template) and looked up by time.
import { get } from 'svelte/store';
import type { VideoPlay } from '#lib/api/model';
import { fetchInvidious } from '#lib/api/invidious/request';
import { pickStoryboard } from '#lib/player/storyboard';
import { generateThumbnailWebVTT, storyboardThumbnails } from '#lib/player/thumbnails';
import type { Previews } from './previewLookup';
import { invidiousInstanceStore } from '#lib/store';

export async function loadPreviews(video: VideoPlay, length: number): Promise<Previews | undefined> {
	const board = pickStoryboard(video.storyboards ?? []);
	if (!board) return undefined;
	let vtt: string | undefined;
	if (video.fallbackPatch === 'youtubejs') {
		if (board.rows === undefined || board.columns === undefined) return undefined;
		vtt = generateThumbnailWebVTT({ ...board, rows: board.rows, columns: board.columns }, length);
	} else if (!video.fallbackPatch) {
		const answer = await fetchInvidious(`${get(invidiousInstanceStore)}${board.url}`);
		if (answer.ok) vtt = await answer.text();
	}
	if (!vtt) return undefined;
	const instance = get(invidiousInstanceStore);
	const tiles = (await storyboardThumbnails(vtt)).map((tile) => {
		const url = tile.url.split('#xywh=')[0];
		return { ...tile, url: url.startsWith('/') ? `${instance}${url}` : url };
	});
	const sheets: Record<string, number> = {};
	for (const tile of tiles) sheets[tile.url] = Math.max(sheets[tile.url] ?? 0, tile.xCoord + tile.width);
	return tiles.length ? { tiles, sheets } : undefined;
}
