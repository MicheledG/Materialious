// The seek-preview lookup, free of the app's stores so it runs under `node --test`.
import type { TimelineThumbnail } from '#lib/player/thumbnails';

export type Preview = {
	url: string;
	x: number;
	y: number;
	width: number;
	height: number;
	/** The width of the whole sheet the tile sits on. */
	sheet: number;
};

export type Previews = { tiles: TimelineThumbnail[]; sheets: Record<string, number> };

/** The tile showing `time`: the last one that starts at or before it. */
export function previewAt(previews: Previews | undefined, time: number): Preview | undefined {
	if (!previews) return undefined;
	const list = previews.tiles;
	let low = 0;
	let high = list.length - 1;
	let found = 0;
	while (low <= high) {
		const mid = (low + high) >> 1;
		if (list[mid].startTime <= time) {
			found = mid;
			low = mid + 1;
		} else high = mid - 1;
	}
	const tile = list[found];
	return {
		url: tile.url,
		x: tile.xCoord,
		y: tile.yCoord,
		width: tile.width,
		height: tile.height,
		sheet: previews.sheets[tile.url] ?? tile.width
	};
}
