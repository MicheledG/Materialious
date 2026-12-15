// The lowest height the TV's Auto quality may pick: the screen's own height (1080 on a 1080p
// set), or the best track that fits the screen's pixel budget when the video has nothing that tall.

export function autoMinHeight(
	tracks: readonly { width?: number | null; height?: number | null }[],
	screenWidth: number,
	screenHeight: number,
	pixelRatio: number
): number {
	const width = Math.round(screenWidth * pixelRatio);
	const height = Math.round(screenHeight * pixelRatio);
	const fitting = tracks.filter((t) => (t.width ?? 0) * (t.height ?? 0) <= width * height);
	const tallest = Math.max(0, ...fitting.map((t) => t.height ?? 0));
	return Math.min(height, tallest);
}
