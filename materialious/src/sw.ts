/// <reference lib="webworker" />
// The installed web app's service worker (scripts: vite.config.ts, src/lib/offline.ts).
//
// It keeps the app shell, so an installed app starts without a network, and caches what a visit
// has already fetched. It never touches video: media requests, ranges and streaming manifests are
// left to the browser.
//
// - Navigations: network first (4 s), the cached SPA fallback page when the network is gone.
// - `/_app/immutable/*` (content hashed): cache first, kept across versions so a page that is still
//   open after an update can load the chunks it had not fetched yet.
// - Thumbnails: stale while revalidate, 300 entries at most.
// - Invidious API reads (`/api/v1/*`, never `/auth/`): network first, 60 entries at most, so a
//   profile's feed is never served to another profile.
//
// An update takes over at once (skipWaiting and clients.claim): navigations always go to the
// network first and every asset is hashed, so nothing stale is served, and SvelteKit reloads the
// page itself when a chunk of the old version is gone.

declare const self: ServiceWorkerGlobalScope & {
	__WB_MANIFEST: { url: string; revision: string | null }[];
};

const SHELL = 'mat-shell-v1';
const IMMUTABLE = 'mat-immutable-v1';
const THUMBS = 'mat-thumbs-v1';
const API = 'mat-api-v1';
const KEEP = new Set([SHELL, IMMUTABLE, THUMBS, API]);
const LIMITS = { [IMMUTABLE]: 500, [THUMBS]: 300, [API]: 60 } as const;
const NAVIGATION_TIMEOUT = 4000;
// The start page, which the static host answers with its SPA fallback (`index.html`) and the node
// build with the client-only shell (ssr is off for every route): the same page for any address.
const FALLBACK = '/';
const FONT = '/inter.ttf';

// Small static files named by the build; the page list is read from the fallback page itself.
// The build lists every file; the icons and the web manifest are all this keeps from it. The page
// chunks come from the fallback page, and the rest of the app from what a visit loads.
const STATIC = self.__WB_MANIFEST
	.map((entry) => entry.url)
	.filter((url) => /^(?:icon|logo|manifest)/.test(url));

const failedCors = new Set<string>();

async function precache(): Promise<void> {
	const cache = await caches.open(SHELL);
	const page = await fetch(FALLBACK, { cache: 'reload' });
	if (!page.ok) throw new Error(`fallback page ${page.status}`);
	const text = await page.clone().text();
	// Only the app's own shell is kept: not a sign-in page a proxy answered with, which would
	// replace every offline start.
	if (page.redirected || !text.includes('__sveltekit_'))
		throw new Error('fallback page is not the app shell');
	await cache.put(FALLBACK, page);
	const assets = new Set<string>(STATIC.map((url) => new URL(url, self.location.origin).pathname));
	assets.add('/_app/env.js');
	assets.add(FONT);
	for (const match of text.matchAll(/(?:(?:href|src)=|import\()"(\/_app\/[^"]+)"/g))
		assets.add(match[1]);
	const immutable = await caches.open(IMMUTABLE);
	await Promise.all(
		[...assets]
			.map(async (path) => {
				const target = path.startsWith('/_app/immutable/') ? immutable : cache;
				if (await target.match(path)) return;
				// Hashed files come from the browser's own cache when the visit has just loaded them.
				const response = await fetch(path, {
					cache: path.startsWith('/_app/immutable/') ? 'default' : 'reload'
				});
				if (response.ok) await target.put(path, response);
			})
			.map((job) => job.catch(() => undefined))
	);
}

self.addEventListener('install', (event) => {
	event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			for (const name of await caches.keys())
				if (name.startsWith('mat-') && !KEEP.has(name)) await caches.delete(name);
			await self.clients.claim();
		})()
	);
});

async function trim(name: keyof typeof LIMITS): Promise<void> {
	const cache = await caches.open(name);
	const keys = await cache.keys();
	for (const key of keys.slice(0, Math.max(0, keys.length - LIMITS[name]))) await cache.delete(key);
}

async function remember(name: keyof typeof LIMITS, request: Request, response: Response) {
	const cache = await caches.open(name);
	await cache.put(request, response);
	await trim(name);
}

function withTimeout(promise: Promise<Response>, ms: number): Promise<Response> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error('timeout')), ms);
		promise.then(
			(value) => (clearTimeout(timer), resolve(value)),
			(error) => (clearTimeout(timer), reject(error))
		);
	});
}

async function navigation(request: Request): Promise<Response> {
	try {
		const response = await withTimeout(fetch(request), NAVIGATION_TIMEOUT);
		// A server error page is no better than the shell: the app renders its own errors.
		if (response.status < 500) return response;
	} catch {
		// Offline or too slow: the shell below.
	}
	return (await caches.match(FALLBACK)) ?? Response.error();
}

// The runtime settings the page imports at start: the network's copy when there is one, else the last.
async function settings(request: Request): Promise<Response> {
	const cache = await caches.open(SHELL);
	try {
		const response = await withTimeout(fetch(request), NAVIGATION_TIMEOUT);
		if (response.ok) void cache.put(request, response.clone());
		return response;
	} catch (error) {
		const hit = await cache.match(request);
		if (hit) return hit;
		throw error;
	}
}

async function immutableAsset(request: Request): Promise<Response> {
	const cache = await caches.open(IMMUTABLE);
	const hit = await cache.match(request);
	if (hit) return hit;
	const response = await fetch(request);
	if (response.ok) void remember(IMMUTABLE, request, response.clone());
	return response;
}

async function thumbnail(request: Request): Promise<Response> {
	const cache = await caches.open(THUMBS);
	const hit = await cache.match(request.url);
	const origin = new URL(request.url).origin;
	const refresh = async (): Promise<Response> => {
		// A cross-origin <img> is no-cors, whose response is opaque and counts for megabytes of
		// storage: ask again with CORS, and leave the hosts that refuse to the browser.
		if (origin !== self.location.origin && !failedCors.has(origin)) {
			try {
				const response = await fetch(request.url, { mode: 'cors', credentials: 'omit' });
				if (response.ok) {
					void remember(THUMBS, new Request(request.url), response.clone());
					return response;
				}
			} catch {
				failedCors.add(origin);
			}
		}
		const response = await fetch(request);
		if (response.ok && response.type !== 'opaque')
			void remember(THUMBS, new Request(request.url), response.clone());
		return response;
	};
	if (hit) {
		void refresh().catch(() => undefined);
		return hit;
	}
	return refresh();
}

async function apiRead(request: Request): Promise<Response> {
	try {
		const response = await withTimeout(fetch(request), 8000);
		if (response.ok) void remember(API, request, response.clone());
		return response;
	} catch (error) {
		const cached = await (await caches.open(API)).match(request);
		if (cached) return cached;
		throw error;
	}
}

const MEDIA = /\.(?:m3u8|mpd|mp4|webm|m4s|m4a|ts)(?:$|\?)|\/videoplayback|googlevideo\.com/;

self.addEventListener('fetch', (event) => {
	const { request } = event;
	if (request.method !== 'GET' || request.headers.has('range')) return;
	const url = new URL(request.url);
	if (!url.protocol.startsWith('http') || MEDIA.test(request.url)) return;
	if (['video', 'audio', 'track'].includes(request.destination)) return;
	const sameOrigin = url.origin === self.location.origin;

	if (request.mode === 'navigate' && sameOrigin) {
		if (url.pathname === '/sw.js' || url.pathname.startsWith('/api/')) return;
		event.respondWith(navigation(request));
	} else if (
		sameOrigin &&
		(url.pathname === FONT || STATIC.some((entry) => `/${entry}` === url.pathname))
	) {
		event.respondWith(caches.match(url.pathname).then((hit) => hit ?? fetch(request)));
	} else if (sameOrigin && url.pathname === '/_app/env.js') {
		event.respondWith(settings(request));
	} else if (sameOrigin && url.pathname.startsWith('/_app/immutable/')) {
		event.respondWith(immutableAsset(request));
	} else if (request.destination === 'image') {
		event.respondWith(thumbnail(request));
	} else if (
		url.pathname.startsWith('/api/v1/') &&
		!url.pathname.startsWith('/api/v1/auth/') &&
		!request.headers.has('authorization')
	) {
		event.respondWith(apiRead(request));
	}
});

// The page lists what it has already loaded (fonts, chunks and styles of the first visit, which
// the worker had no hand in), so the next start has them.
self.addEventListener('message', (event) => {
	const data = event.data as { type?: string; urls?: string[] } | undefined;
	if (data?.type !== 'CACHE_URLS' || !Array.isArray(data.urls)) return;
	event.waitUntil(
		(async () => {
			const cache = await caches.open(IMMUTABLE);
			for (const href of data.urls ?? []) {
				const url = new URL(href, self.location.origin);
				if (url.origin !== self.location.origin) continue;
				if (!url.pathname.startsWith('/_app/immutable/') && url.pathname !== FONT) continue;
				if (await cache.match(url.pathname)) continue;
				const response = await fetch(url.pathname).catch(() => null);
				if (response?.ok) await cache.put(url.pathname, response);
			}
			await trim(IMMUTABLE);
		})()
	);
});
