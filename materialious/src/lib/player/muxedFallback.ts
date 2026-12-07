// When a DASH stream is refused, which media to play instead — kept free of
// the player and the stores so it can be tested with plain `node --test`.
//
// YouTube limits the adaptive (DASH) streams Invidious and its companion
// serve: their googlevideo URLs answer 206 for about the first MiB of a range
// and 403 for anything past it, so a DASH video stalls at about a minute while
// the muxed progressive format (itag 18, 360p with sound) plays whole
// (iv-org/invidious-companion#413, #405). The muxed stream is one file a media
// element plays straight, so the fork offers it as the way to keep watching.

/** The `BAD_HTTP_STATUS` code Shaka reports an HTTP refusal with. */
const BAD_HTTP_STATUS = 1001;

/** As much of a Shaka error as the decision reads. */
export interface RefusalLike {
	code?: number;
	data?: unknown;
}

/** The HTTP status of a `BAD_HTTP_STATUS` error, which Shaka puts first in its data. */
function refusedStatus(error: RefusalLike): number | undefined {
	const data = Array.isArray(error.data) ? error.data : undefined;
	return data?.find((value) => typeof value === 'number') as number | undefined;
}

/**
 * A refusal a muxed stream answers: an HTTP 403, however it is reported — as
 * Shaka's `BAD_HTTP_STATUS` with the status in its data, or as the bare
 * status from a media element's own error.
 */
export function isRefusedStream(error: RefusalLike | undefined): boolean {
	if (!error) return false;
	if (error.code === BAD_HTTP_STATUS) return refusedStatus(error) === 403;
	return error.code === 403;
}

export interface MuxedStream {
	url: string;
	itag: string;
	type: string;
	qualityLabel: string;
}

/**
 * The muxed stream to play instead, or null when none is usable: a
 * progressive format with a URL other than the one already playing, preferring
 * itag 18, the 360p mp4 Invidious always lists.
 */
export function pickMuxedStream(
	streams: MuxedStream[] | undefined,
	currentUrl: string | undefined
): MuxedStream | null {
	const usable = (streams ?? []).filter(
		(stream) => typeof stream.url === 'string' && stream.url !== '' && stream.url !== currentUrl
	);
	if (usable.length === 0) return null;
	return (
		usable.find((stream) => stream.itag === '18') ??
		usable.find((stream) => stream.type.startsWith('video/mp4')) ??
		usable[0]
	);
}

/** Whether the muxed stream can be offered: not for live, audio-only or a second failure. */
export function muxedFallbackApplies(input: {
	stream?: MuxedStream | null;
	currentUrl?: string;
	liveNow: boolean;
	audioOnly: boolean;
	alreadyFellBack: boolean;
}): boolean {
	if (input.liveNow || input.audioOnly || input.alreadyFellBack) return false;
	return !!input.stream && input.stream.url !== input.currentUrl;
}

/**
 * Where the muxed stream starts: a little before where playback was, so the
 * viewer loses no line of what was playing.
 */
export function muxedResumeTime(position: number): number {
	const at = Number.isFinite(position) ? position : 0;
	return Math.max(0, Math.floor(at) - 2);
}
