// Mints a WebPO playback token in the page itself, with the browser's own
// BotGuard VM, as LuanRT's `yt-sabr-shaka-demo` does: the challenge comes from
// the WAA `Create` call (the interpreter script is part of its answer), the
// integrity token from `GenerateIT`, and both go through this page's proxy
// route, so the browser fingerprint BotGuard reads is the one that plays.
//
// bgutils-js is loaded on demand: a page that never mints in the browser does
// not carry it.

import { fetchViaProxy, originalFetch } from '#lib/fetchProxy';

const REQUEST_TIMEOUT_MS = 15_000;

// BotGuard reads the page's globals while its VM runs, and one interpreter
// script defines one global: two mints at once would share a VM name.
let queue: Promise<unknown> = Promise.resolve();

function serialised<T>(run: () => Promise<T>): Promise<T> {
	const result = queue.then(run, run);
	queue = result.catch(() => undefined);
	return result;
}

/** Whether this page can run BotGuard itself. */
export function browserMintSupported(): boolean {
	// A Samsung TV's engine (Chromium 69) has no `AbortSignal.timeout` and
	// cannot run the current BotGuard VM: it mints on the backend.
	if (typeof navigator !== 'undefined' && /\bTizen\b/.test(navigator.userAgent)) return false;
	return (
		typeof window !== 'undefined' &&
		typeof document !== 'undefined' &&
		typeof BigInt === 'function' &&
		typeof WebAssembly === 'object' &&
		typeof AbortSignal !== 'undefined' &&
		typeof AbortSignal.timeout === 'function'
	);
}

function isNativeFunction(fn: unknown): boolean {
	return typeof fn === 'function' && /\[native code\]/.test(Function.prototype.toString.call(fn));
}

/**
 * Runs `run` with the browser's own `window.fetch` in place. BotGuard reads
 * the page it runs in, and a page whose `fetch` is not native (this app's is
 * the proxy's) is answered by `GenerateIT` with a null integrity token.
 */
async function withNativeFetch<T>(run: () => Promise<T>): Promise<T> {
	const current = window.fetch;
	if (isNativeFunction(current)) return run();

	let native: typeof fetch | undefined = isNativeFunction(originalFetch)
		? originalFetch
		: undefined;
	let frame: HTMLIFrameElement | undefined;
	if (!native) {
		frame = document.createElement('iframe');
		frame.style.display = 'none';
		document.body.appendChild(frame);
		native = frame.contentWindow?.fetch;
	}
	if (!native) throw new Error('No native fetch to run BotGuard with');

	window.fetch = native;
	try {
		return await run();
	} finally {
		window.fetch = current;
		frame?.remove();
	}
}

async function mintInPage(requestKey: string, contentBinding: string): Promise<string> {
	const [{ BotGuardClient, getChallenge }, { WebPoMinter }, { buildURL, getHeaders }] =
		await Promise.all([
			import('bgutils-js/botguard'),
			import('bgutils-js/webpo'),
			import('bgutils-js/utils')
		]);

	const fetchFunction = (input: string | URL | Request, init?: RequestInit) =>
		fetchViaProxy(input, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });

	const challenge = await getChallenge({ requestKey, fetchFunction, useYouTubeAPI: true });
	const script = challenge.interpreterJavascript?.privateDoNotAccessOrElseSafeScriptWrappedValue;
	if (!script || !challenge.program || !challenge.globalName) {
		throw new Error('BotGuard challenge was incomplete');
	}

	const element = document.createElement('script');
	element.id = challenge.interpreterHash ?? 'materialious-botguard';
	element.textContent = script;
	document.head.appendChild(element);

	let client: Awaited<ReturnType<typeof BotGuardClient.create>> | undefined;
	try {
		const webPoSignalOutput: Parameters<typeof WebPoMinter.create>[1] = [];
		const botguardResponse = await withNativeFetch(async () => {
			client = await BotGuardClient.create({
				program: challenge.program,
				globalName: challenge.globalName,
				globalObject: globalThis
			});
			return client.snapshot({ webPoSignalOutput });
		});
		if (!botguardResponse) throw new Error('BotGuard returned an empty snapshot');

		const response = await fetchFunction(buildURL('GenerateIT', true), {
			method: 'POST',
			headers: getHeaders(),
			body: JSON.stringify([requestKey, botguardResponse])
		});
		if (!response.ok) throw new Error(`GenerateIT failed with HTTP ${response.status}`);

		const [integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken] =
			(await response.json()) as [string, number, number, string];
		if (!integrityToken) throw new Error('GenerateIT returned no integrity token');

		const minter = await WebPoMinter.create(
			{ integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken },
			webPoSignalOutput
		);
		const token = await minter.mintAsWebsafeString(contentBinding);
		if (!token) throw new Error('WebPO minter returned an empty token');
		return token;
	} finally {
		try {
			await client?.shutdown();
		} catch {
			// Cleanup must not mask the mint's own error.
		}
		element.remove();
	}
}

/** Mints a WebPO token bound to `contentBinding` in this page's BotGuard VM. */
export function browserPoTokenMinter(requestKey: string, contentBinding: string): Promise<string> {
	return serialised(() => mintInPage(requestKey, contentBinding));
}
