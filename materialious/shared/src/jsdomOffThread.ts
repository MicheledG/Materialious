import { fork, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { mintTimeZone } from './browserRuntime.js';

/**
 * Mints a WebPO token in a separate process.
 *
 * BotGuard in JSDOM keeps the thread it runs on busy for hundreds of milliseconds at a time
 * (several times that on a small NAS), and the first call also loads jsdom. In the server's
 * own process that froze every other request meanwhile: the watch page's saved position, its
 * script chunks, its timers. Here the server only passes a message.
 *
 * A process, not a worker thread: the mint needs a time zone other than UTC, and a worker
 * cannot change its zone (setting `TZ` in one has no effect), while a process can start in it.
 */

interface Pending {
	resolve(token: string): void;
	reject(error: Error): void;
}

let child: ChildProcess | undefined;
let nextId = 1;
const pending = new Map<number, Pending>();

function failAll(error: Error): void {
	for (const entry of pending.values()) entry.reject(error);
	pending.clear();
}

function start(): ChildProcess {
	if (child && child.connected) return child;

	const zone = mintTimeZone();
	const process_ = fork(fileURLToPath(new URL('./jsdomWorker.js', import.meta.url)), [], {
		env: { ...process.env, ...(zone ? { TZ: zone } : {}) },
		execArgv: [],
		serialization: 'json'
	});
	process_.on('message', (message: Record<string, unknown>) => {
		if (typeof message.id !== 'number') return;
		const entry = pending.get(message.id);
		if (!entry) return;
		pending.delete(message.id);
		if (typeof message.token === 'string') {
			entry.resolve(message.token);
			return;
		}
		const failure = message.error as { message?: string; diagnostics?: unknown } | undefined;
		const error = new Error(failure?.message ?? 'PO token mint failed') as Error & {
			diagnostics?: unknown;
		};
		if (failure?.diagnostics !== undefined) error.diagnostics = failure.diagnostics;
		entry.reject(error);
	});
	// A process that is gone takes its mints with it; the next call starts a new one.
	process_.on('exit', () => {
		if (child === process_) child = undefined;
		failAll(new Error('The PO token process stopped'));
	});
	process_.on('error', (error) => {
		if (child === process_) child = undefined;
		failAll(error);
	});
	// The server's own listener keeps it alive; this process must not keep a build or a test alive.
	process_.unref();
	process_.channel?.unref();
	child = process_;
	return process_;
}

/** Starts the process now, so the first request does not wait for jsdom to load. */
export function warmPoTokenProcess(): void {
	start();
}

export function mintPoTokenOffThread(
	requestKey: string,
	contentBinding: string,
	forceRefresh = false
): Promise<string> {
	return new Promise((resolve, reject) => {
		const id = nextId++;
		pending.set(id, { resolve, reject });
		try {
			start().send({ id, requestKey, contentBinding, forceRefresh }, (error) => {
				if (!error) return;
				pending.delete(id);
				reject(error);
			});
		} catch (error) {
			pending.delete(id);
			reject(error instanceof Error ? error : new Error(String(error)));
		}
	});
}
