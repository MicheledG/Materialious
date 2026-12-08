// What a player needs to reach YouTube from this page (docs/FORK.md, "Playing
// through the backend proxy").
//
// A browser page cannot fetch YouTube's endpoints as itself — YouTube answers
// cross-origin — and a `file://` page cannot either, whoever asks. So a
// player's requests go through the instance's backend proxy: each address is
// rewritten to the proxy's, keeping the method, headers and body it set out
// with (a SABR segment is a POST of a protobuf body whose answer streams).
//
// The routing decision is an argument (`PlaybackRequestRoute`) and the fetch to
// send through is another: the rules here are unit tested with `node --test`
// (test/proxy-rules.test.ts).
import { proxiedRequestUrl, type ProxyRequestInput } from '../proxyUrl';

export interface PlaybackRequestRoute {
	android: boolean;
	proxyBase: string;
	companion: boolean;
	pageOrigin: string | null;
}

export type PlaybackFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/**
 * The records of the responses the player's fetch made through the proxy: the
 * bytes each delivered, so a consumer that needs every chunk (the SABR
 * adapter) reads them as the proxy sent them.
 */
const bodyTracker = new WeakMap<Response, BodyRecord>();

/** What one proxied response delivered, and who is waiting for more. */
interface BodyRecord {
	chunks: Uint8Array[];
	chunkStart: number;
	chunkEnd: number;
	bytes: number;
	/** Chunks not yet read by the body's own consumer. */
	ready: number;
	finished: boolean;
	/** Why the wire stopped, when it did not end: an abort, a dropped connection. */
	failure?: unknown;
	waiters: Array<() => void>;
	/** Set once `proxiedBody` reads the record: it has no backpressure to keep. */
	drained: boolean;
	/** Starts the read of the next chunk, if none is under way. */
	read: () => void;
}

/**
 * The fetch a player (YouTube.js, googlevideo's SABR stream) makes its
 * requests with: every request rewritten to the proxy's address.
 */
export function playbackFetch(route: PlaybackRequestRoute, base: PlaybackFetch): PlaybackFetch {
	return async (input, init) => {
		const target = input instanceof Request ? input.url : input.toString();
		if (target.startsWith('blob:')) {
			// The page's own object: there is nothing to proxy. A browser refuses
			// a HEAD of a `blob:` address (net::ERR_METHOD_NOT_SUPPORTED, logged
			// as a failed resource each time the player probes its manifest), so
			// the probe is answered from a GET's headers.
			if (init?.method?.toUpperCase() === 'HEAD') {
				const probe = await base(target, { ...init, method: 'GET' });
				void probe.body?.cancel();
				return new Response(null, { status: probe.status, headers: probe.headers });
			}
			return base(target, init);
		}
		const proxied = proxiedRequestUrl({ target, ...route } satisfies ProxyRequestInput);
		if (proxied === target) return base(input, init);
		// A player may ask its fetch to send credentials, and a browser then
		// refuses any credentials mode but `include`; the proxy's own origin
		// decides that, and this side carries the session.
		if (init?.credentials === 'include') {
			return base(proxied, { ...init, credentials: 'same-origin' });
		}
		return base(proxied, init);
	};
}

/**
 * A manifest the page produced itself, as an object URL: the streams inside
 * it already name the proxy, and a `blob:` address is fetched as it is (the
 * player's fetch passes it through), so the manifest reaches Shaka without
 * being handed to the proxy as a target.
 */
export function pageObjectUrl(blob: Blob): string {
	return URL.createObjectURL(blob);
}

/**
 * `response` with its body passed on as it arrives, and every chunk kept: a
 * consumer that needs the traffic itself (the SABR adapter, which must see
 * each chunk the proxy sent) reads it with `proxiedBody`.
 */
export function recordProxiedBody(response: Response): Response {
	if (!response.body || response.bodyUsed) return response;

	const record: BodyRecord = {
		chunks: [],
		chunkStart: 0,
		chunkEnd: 0,
		bytes: 0,
		ready: 0,
		finished: false,
		waiters: [],
		drained: false,
		read: () => undefined
	};
	const reader = response.body.getReader();
	let reading: Promise<void> | undefined;

	// Reading starts at once: a stream may hand its first chunk to a `read()`
	// that was already waiting, and one started in `pull` would miss it.
	const next = (): Promise<void> => {
		if (reading) return reading;
		// A read that fails (the request was aborted, the connection dropped) ends
		// the record with its reason, for whoever reads it to see. Left to reject
		// here, nobody holds the promise and it surfaced as an uncaught page error
		// ("signal is aborted without reason") on every aborted segment.
		reading = reader.read().then(
			({ value, done }) => {
				reading = undefined;
				if (done) {
					record.finished = true;
					for (const wake of record.waiters.splice(0)) wake();
					return;
				}
				if (!value) {
					void next();
					return;
				}
				// A stream's creator may reuse one buffer for every chunk: the copy
				// is what it sent.
				record.chunks.push(value.slice());
				record.chunkEnd += 1;
				record.ready += 1;
				record.bytes += value.byteLength;
				for (const wake of record.waiters.splice(0)) wake();
				// The stream is kept ahead of its reader. `proxiedBody` takes chunks
				// from the record and never from the stream, so for it nothing
				// counts as unread and the wire is read to its end.
				if (record.drained || record.ready < 4) void next();
			},
			(failure: unknown) => {
				reading = undefined;
				record.failure = failure;
				record.finished = true;
				for (const wake of record.waiters.splice(0)) wake();
			}
		);
		return reading;
	};
	record.read = () => void next();
	void next();

	const body = new ReadableStream<Uint8Array>({
		async pull(controller) {
			while (record.ready === 0 && !record.finished) await next();
			if (record.ready === 0) {
				if (record.failure !== undefined) controller.error(record.failure);
				else controller.close();
				return;
			}
			record.ready -= 1;
			controller.enqueue(record.chunks[record.chunkStart++]);
		},
		async cancel(reason) {
			record.finished = true;
			for (const wake of record.waiters.splice(0)) wake();
			await reader.cancel(reason);
		}
	});

	const recorded = new Response(body, {
		status: response.status,
		statusText: response.statusText,
		headers: response.headers
	});
	bodyTracker.set(recorded, record);
	return recorded;
}

/** Whether `response` is one the player's own fetch made through the proxy. */
export function isProxiedBody(response: Response): boolean {
	return bodyTracker.has(response);
}

/** Waits for the body to have delivered more, or to have ended. */
function waitForChunks(record: BodyRecord, index: number): Promise<void> {
	if (record.finished || record.chunkEnd > index) return Promise.resolve();
	return new Promise((resolve) => record.waiters.push(resolve));
}

/** Every chunk the body has delivered so far, as the proxy sent it. */
export function proxiedChunksOf(response: Response): Uint8Array[] {
	return bodyTracker.get(response)?.chunks ?? [];
}

/**
 * Every chunk the proxy delivered, in order, as it arrives: read this instead
 * of the response's own body when each chunk matters (a UMP stream is a run
 * of length-prefixed frames).
 */
export async function* proxiedBody(response: Response): AsyncGenerator<Uint8Array> {
	const record = bodyTracker.get(response);
	if (!record) throw new Error('The player did not make this response through the proxy');

	record.drained = true;
	record.read();
	let index = 0;
	for (;;) {
		await waitForChunks(record, index);
		while (index < record.chunkEnd) yield record.chunks[index++];
		if (record.finished) {
			if (record.failure !== undefined) throw record.failure;
			return;
		}
	}
}
