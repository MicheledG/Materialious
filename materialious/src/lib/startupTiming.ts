// Where the time goes between opening a watch page and the first video frame.
// Marks are debug logs (`[Startup] <video> <stage> +<ms>`), kept in memory too
// so a test or a measuring script can read them from `window.__startup`.
// Its only import has none of its own, so it loads anywhere and is unit tested with `node --test`.

import { traceBegin, traceLine } from './player/startupTrace';

const starts = new Map<string, number>();
const marks = new Map<string, { stage: string; ms: number }[]>();

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

let currentVideo: string | undefined;
let longTasksWatched = false;

// A stretch where the page's own thread could not run: every wait that ends together with
// one (a timer, a response already in) is blocked by it, not by the network.
function watchLongTasks(): void {
	if (longTasksWatched || typeof PerformanceObserver === 'undefined') return;
	longTasksWatched = true;
	try {
		new PerformanceObserver((list) => {
			for (const entry of list.getEntries()) {
				if (entry.duration < 200 || !currentVideo) continue;
				startupMark(
					currentVideo,
					`longtask ${Math.round(entry.duration)}ms from ${Math.round(entry.startTime)}`
				);
			}
		}).observe({ type: 'longtask', buffered: true });
	} catch {
		// longtask entries are not offered here
	}
}

/** Starts (or restarts) the clock for a video. */
export function startupBegin(videoId: string): void {
	starts.set(videoId, now());
	marks.set(videoId, []);
	currentVideo = videoId;
	traceBegin(videoId);
	watchLongTasks();
}

/** Records a stage at the time since `startupBegin`; ignored without a start. */
export function startupMark(videoId: string, stage: string): void {
	const start = starts.get(videoId);
	if (start === undefined) return;
	const ms = Math.round(now() - start);
	marks.get(videoId)?.push({ stage, ms });
	console.debug(`[Startup] ${videoId} ${stage} +${ms}ms`);
	traceLine('startup', `mark ${stage}`);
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
