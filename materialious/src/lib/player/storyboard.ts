// No imports, so it is unit tested with `node --test`.

/**
 * The storyboard to draw seek previews from: the smallest one at least 160 px
 * wide (YouTube offers 48, 80, 160 and 320), else the largest there is.
 */
export function pickStoryboard<T extends { width: number }>(boards: readonly T[]): T | undefined {
	const sorted = [...boards].filter((board) => board.width > 0).sort((a, b) => a.width - b.width);
	return sorted.find((board) => board.width >= 160) ?? sorted.at(-1);
}
