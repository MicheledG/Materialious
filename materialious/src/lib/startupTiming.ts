// Where the time goes between opening a watch page and the first video frame.
// Marks are debug logs (`[Startup] <video> <stage> +<ms>`), kept in memory too
// so a test or a measuring script can read them from `window.__startup`.
// No imports, so it loads anywhere and is unit tested with `node --test`.

const starts = new Map<string, number>();
const marks = new Map<string, { stage: string; ms: number }[]>();

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Starts (or restarts) the clock for a video. */
export function startupBegin(videoId: string): void {
	starts.set(videoId, now());
	marks.set(videoId, []);
}

/** Records a stage at the time since `startupBegin`; ignored without a start. */
export function startupMark(videoId: string, stage: string): void {
	const start = starts.get(videoId);
	if (start === undefined) return;
	const ms = Math.round(now() - start);
	marks.get(videoId)?.push({ stage, ms });
	console.debug(`[Startup] ${videoId} ${stage} +${ms}ms`);
	const holder = globalThis as { __startup?: Record<string, { stage: string; ms: number }[]> };
	(holder.__startup ??= {})[videoId] = marks.get(videoId) ?? [];
}

/** Marks a stage once only; later calls of the same stage are ignored. */
export function startupMarkOnce(videoId: string, stage: string): void {
	if (marks.get(videoId)?.some((mark) => mark.stage === stage)) return;
	startupMark(videoId, stage);
}

export function startupMarks(videoId: string): { stage: string; ms: number }[] {
	return marks.get(videoId) ?? [];
}
