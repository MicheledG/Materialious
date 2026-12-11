// What to do when a plain stream is refused (an HTTP 403 from googlevideo).
//
// YouTube cuts some plain streams off part way: they answer the first minute
// and refuse the rest (the case TubeHaus calls a cut-off, server/parts/
// engine_video.py `gv_cut_off`). A refusal right at the start is the other
// thing — an address that expired or never matched — which a fresh player
// response fixes. So: a refusal after playback has begun means SABR for this
// video; a refusal at the start gets one reload, and a second means SABR too.
//
// Pure, unit tested with `node --test` (test/plain-dash.test.ts).

/** Seconds of playback after which a refusal is a cut-off, not a bad start. */
export const CUT_OFF_AFTER_SECONDS = 5;

export type PlainRefusalAction = 'reload' | 'sabr';

export function plainRefusalAction(input: {
	playbackSeconds: number;
	refusalsSoFar: number;
}): PlainRefusalAction {
	if (input.playbackSeconds > CUT_OFF_AFTER_SECONDS) return 'sabr';
	return input.refusalsSoFar >= 1 ? 'sabr' : 'reload';
}
