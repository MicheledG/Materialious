import { error } from '@sveltejs/kit';
import { MAX_BODY_BYTES } from '#lib/remote/protocol';
import { RemoteRelay } from './relay';

// One relay per process. It is kept on globalThis so a dev-server reload does
// not drop every connected TV.
const holder = globalThis as unknown as { __materialiousRemoteRelay?: RemoteRelay };
export const relay: RemoteRelay = (holder.__materialiousRemoteRelay ??= new RemoteRelay());

export function requireUser(locals: App.Locals): string {
	if (!locals.userId) throw error(401);
	return locals.userId;
}

export async function readJson(request: Request): Promise<unknown> {
	const declared = Number(request.headers.get('content-length') ?? 0);
	if (declared > MAX_BODY_BYTES) throw error(413, 'Too large');
	const text = await request.text();
	if (text.length > MAX_BODY_BYTES) throw error(413, 'Too large');
	try {
		return JSON.parse(text);
	} catch {
		throw error(400, 'Invalid request');
	}
}

// Open streams per address. A home's devices share one public address, so the
// cap is higher than the watch party's.
const MAX_STREAMS_PER_ADDRESS = 40;
const streams = new Map<string, number>();

export function acquireStream(address: string): boolean {
	const count = streams.get(address) ?? 0;
	if (count >= MAX_STREAMS_PER_ADDRESS) return false;
	streams.set(address, count + 1);
	return true;
}

export function releaseStream(address: string): void {
	const count = (streams.get(address) ?? 1) - 1;
	if (count <= 0) streams.delete(address);
	else streams.set(address, count);
}

const SSE_HEADERS = {
	'Content-Type': 'text/event-stream',
	'Cache-Control': 'no-cache, no-transform',
	Connection: 'keep-alive',
	'X-Accel-Buffering': 'no'
};

// Open streams by the session that opened them. A stream is only checked when
// it opens, so ending a session has to end its streams too, or a signed-out
// TV would keep receiving commands.
interface OwnedStream {
	userId: string;
	sessionId: string | undefined;
	kick: () => void;
}
const owned = new Set<OwnedStream>();

/** Ends every stream of `userId` that a session other than `keepSessionId` opened. */
export function closeOtherStreams(userId: string, keepSessionId: string | undefined): number {
	let closed = 0;
	for (const stream of [...owned]) {
		if (stream.userId === userId && stream.sessionId !== keepSessionId) {
			stream.kick();
			closed++;
		}
	}
	return closed;
}

/**
 * A server-sent event stream. `open` is given `send` and returns a close
 * function; the stream ends when the client goes (cancel) or `send` fails.
 */
export function eventStream<T>(
	address: string,
	open: (send: (event: T) => void) => { close: () => void } | null,
	owner?: { userId: string; sessionId: string | undefined }
): Response {
	if (!acquireStream(address)) throw error(429, 'Too many connections');

	const encoder = new TextEncoder();
	let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
	let heartbeat: ReturnType<typeof setInterval> | undefined;
	let handle: { close: () => void } | null = null;
	let stopped = false;
	const pending: T[] = [];

	let entry: OwnedStream | undefined;

	const stop = () => {
		if (stopped) return;
		stopped = true;
		if (entry) owned.delete(entry);
		if (heartbeat) clearInterval(heartbeat);
		handle?.close();
		releaseStream(address);
	};

	const send = (event: T) => {
		if (stopped) return;
		if (!controller) {
			pending.push(event);
			return;
		}
		try {
			controller.enqueue(encoder.encode('data: ' + JSON.stringify(event) + '\n\n'));
		} catch {
			stop();
		}
	};

	handle = open(send);
	if (!handle) {
		releaseStream(address);
		throw error(404, 'Not found');
	}

	if (owner) {
		entry = {
			userId: owner.userId,
			sessionId: owner.sessionId,
			kick: () => {
				stop();
				try {
					controller?.close();
				} catch {
					// Already closed.
				}
			}
		};
		owned.add(entry);
	}

	const stream = new ReadableStream<Uint8Array>({
		start(c) {
			controller = c;
			// Tells a proxy to start streaming and the client to reconnect fast.
			controller.enqueue(encoder.encode('retry: 3000\n\n'));
			for (const event of pending.splice(0)) send(event);
			heartbeat = setInterval(() => {
				try {
					controller?.enqueue(encoder.encode(': ping\n\n'));
				} catch {
					stop();
				}
			}, 25_000);
		},
		cancel() {
			stop();
		}
	});

	return new Response(stream, { headers: SSE_HEADERS });
}
