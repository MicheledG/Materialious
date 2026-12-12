import { backendFetch } from '#lib/api/backend/request';
import { createSseParser } from './sseParser';

// Reads a server-sent event stream with fetch() instead of EventSource: it must
// carry `Authorization: Bearer` (the Android app and the Tizen `file://` page
// have no cookie for the backend), and it has to run on Chromium 69.

export type StreamStatus = 'connecting' | 'live' | 'reconnecting' | 'denied' | 'gone';

export interface EventStream {
	close: () => void;
}

const FIRST_RETRY_MS = 1000;
const MAX_RETRY_MS = 15000;
// The server pings every 25 s; silence for longer than this is a dead socket.
const IDLE_MS = 60000;

export function openEventStream(
	path: string,
	onEvent: (payload: unknown) => void,
	onStatus: (status: StreamStatus) => void
): EventStream {
	let closed = false;
	let abort: AbortController | undefined;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;
	let delay = FIRST_RETRY_MS;

	function schedule() {
		if (closed) return;
		onStatus('reconnecting');
		retryTimer = setTimeout(run, delay);
		delay = Math.min(MAX_RETRY_MS, delay * 2);
	}

	async function run() {
		if (closed) return;
		const controller = new AbortController();
		abort = controller;
		let idle: ReturnType<typeof setTimeout> | undefined;
		const watch = () => {
			if (idle) clearTimeout(idle);
			idle = setTimeout(() => controller.abort(), IDLE_MS);
		};

		try {
			watch();
			const response = await backendFetch(path, {
				headers: { Accept: 'text/event-stream' },
				signal: controller.signal,
				cache: 'no-store'
			});
			if (response.status === 401 || response.status === 403) {
				closed = true;
				onStatus('denied');
				return;
			}
			if (response.status === 404) {
				closed = true;
				onStatus('gone');
				return;
			}
			if (!response.ok || !response.body) throw new Error('stream refused');

			onStatus('live');
			const reader = response.body.getReader();
			const decoder = new TextDecoder();
			const parser = createSseParser();
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				watch();
				delay = FIRST_RETRY_MS;
				for (const data of parser.push(decoder.decode(value, { stream: true }))) {
					let payload: unknown;
					try {
						payload = JSON.parse(data);
					} catch {
						continue;
					}
					onEvent(payload);
				}
			}
		} catch {
			// Fall through to a retry.
		} finally {
			if (idle) clearTimeout(idle);
		}
		schedule();
	}

	onStatus('connecting');
	void run();

	return {
		close() {
			closed = true;
			if (retryTimer) clearTimeout(retryTimer);
			if (abort) abort.abort();
		}
	};
}
