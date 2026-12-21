// What happens to a video in its first seconds, for the TV's debug beacon: seeks, gap jumps,
// stalls, SponsorBlock skips and the start-up marks, each with the time since the load began.
// Off unless the page has a sink: the beacon of a `TIZEN_DEBUG_BEACON=1` build defines
// `window.__tizenBeaconSend`, and a test or the simulator sets `window.__tvTraceOn`; without
// either nothing is stored or sent. No imports, so it is unit tested with `node --test`.

export type TraceKind = 'startup' | 'skips';

/** Only the beginning of a video is traced: later events are the viewer's own doing. */
export const TRACE_WINDOW_MS = 30_000;

type Holder = {
	__tizenBeaconSend?: (kind: string, message: string) => void;
	__tvTraceOn?: boolean;
	__tvTrace?: { kind: TraceKind; line: string }[];
};

const holder = globalThis as unknown as Holder;
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

let begun = 0;
let tracedVideo = '';

/** Whether anything listens; the callers skip building a line when nothing does. */
export function traceActive(): boolean {
	return !!holder.__tizenBeaconSend || !!holder.__tvTraceOn;
}

/** A video's load starts: the clock of the next 30 seconds. */
export function traceBegin(videoId: string): void {
	begun = now();
	tracedVideo = videoId;
}

/** Milliseconds since `traceBegin`. */
export function traceElapsed(): number {
	return Math.round(now() - begun);
}

/** `media` is the playhead, when the line is about it. */
export function traceLine(kind: TraceKind, text: string, media?: number): void {
	if (!traceActive() || !tracedVideo) return;
	const elapsed = traceElapsed();
	if (elapsed > TRACE_WINDOW_MS) return;
	const line =
		`${tracedVideo} +${elapsed}ms` +
		(media !== undefined && Number.isFinite(media) ? ` t=${media.toFixed(2)}` : '') +
		` ${text}`;
	if (holder.__tvTraceOn) (holder.__tvTrace ??= []).push({ kind, line });
	holder.__tizenBeaconSend?.(kind, line);
}

/** `[0.00-4.99]` style text for the ranges of a media element's buffer. */
export function bufferedText(ranges: {
	length: number;
	start(i: number): number;
	end(i: number): number;
}): string {
	const parts: string[] = [];
	for (let index = 0; index < ranges.length; index++)
		parts.push(`${ranges.start(index).toFixed(2)}-${ranges.end(index).toFixed(2)}`);
	return `[${parts.join(',')}]`;
}
