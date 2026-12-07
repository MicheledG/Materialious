// The decision the player makes when the server starts refusing its stream,
// kept free of Shaka and the DOM so it can be tested with plain `node --test`.
//
// A stream's URLs are signed for a moment in time. Once that moment passes —
// a video paused or buffered across it, or a long session — the server answers
// 403 for every segment and manifest alike, and retrying the same address can
// never succeed: the player would retry every few seconds forever, showing a
// spinner. The only cure is fresh player data from the backend, and if that is
// refused too, a message instead of an endless load.

/** Shaka's `BAD_HTTP_STATUS` code; a refusal the player must not retry. */
const BAD_HTTP_STATUS = 1001;

export interface StreamFailure {
	/** Shaka's numeric error code, when the failure is a Shaka error. */
	code?: number;
	/** The HTTP status the server answered, when the failure is one. */
	status?: number;
	/** The reason the server gave, from Shaka's error data. */
	reason?: string;
}

export type StreamFailureAction =
	/** Shaka's own retries still apply. */
	| 'retry'
	/** The stream's URLs are dead: fetch the video's player data again, once. */
	| 'refresh'
	/** The refreshed player data was refused too: stop and say so. */
	| 'give-up';

const EXPIRED = /\bexpire(s|d)?\b|\bexpiration\b/i;
const FORBIDDEN = /\bforbidden\b/i;

/**
 * The HTTP status of a `BAD_HTTP_STATUS` error. Shaka puts it first in the
 * error's data (`[uri, status, responseText, headers, type]`).
 */
export function refusedStatus(error: unknown): number | undefined {
	if (!error || typeof error !== 'object') return undefined;
	const data = (error as { data?: unknown }).data;
	if (!Array.isArray(data)) return undefined;
	return data.find((value) => typeof value === 'number');
}

/**
 * A refusal of the stream's URLs because they have expired: a `403`, or a
 * forbidden answer that says so (`expire=…`, "Signature expired"). A `401` is
 * the session's own and is recovered as one.
 */
export function isExpiredStreamRefusal(failure: StreamFailure): boolean {
	if (failure.code !== undefined && failure.code !== BAD_HTTP_STATUS) return false;
	if (failure.status !== undefined && failure.status !== 403) return false;
	if (failure.reason === undefined) return false;
	return EXPIRED.test(failure.reason) || FORBIDDEN.test(failure.reason);
}

/**
 * What to do after `failure`, given how many expired refusals have already
 * been seen and whether fresh player data was fetched for this stream yet.
 *
 * A lone refusal is left to Shaka's retries: the address may still be worth
 * one. Two in a row are a whole round of retries answered the same way, so
 * the URLs themselves are stale and the video's player data is fetched again,
 * once. A refusal after that fetch means the backend hands out refused URLs
 * too: the player stops and says so.
 */
export function streamFailureAction(
	failure: StreamFailure,
	{ expiredRefusals, reloadAttempted }: { expiredRefusals: number; reloadAttempted: boolean }
): StreamFailureAction {
	if (!isExpiredStreamRefusal(failure)) return 'retry';
	if (expiredRefusals < 1) return 'retry';
	return reloadAttempted ? 'give-up' : 'refresh';
}
