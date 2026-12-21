// Watch time to first frame, stage by stage (the `[Startup]` marks of
// src/lib/startupTiming.ts), on a running dev server, in two modes.
//
//   mock     YouTube is replayed from recorded answers with timing that models the
//            live one: the backend's plain answer fast, the page's own `/player` and
//            `/next` slow, the media through a proxy that costs a round trip per
//            request. Nothing leaves the machine. Shows what the app's own order of
//            work costs, which is what a change to it can move.
//   capture  One live load that records the answers mock mode replays. YouTube rate
//            limits a household address: do not loop it.
//
//   node scripts/watchProgressive.mjs --mode mock --base http://127.0.0.1:5808 [--runs 3]
//   node scripts/watchProgressive.mjs --mode capture --base http://127.0.0.1:5807
//
// Options: --video ID, --fixtures DIR (default /tmp/r8/fixtures), --plain MS (plain answer
// delay, 650), --details MS (the page's own /player and /next, 9000), --media MS (one
// proxied media request, 350), --token MS (the caption playback token, 7600).
// --cpu N slows the page's CPU N times (a phone, or a busy laptop).
// --early MS [--earlyShot FILE] saves a screenshot that long after the page opened.
// --answer sabr makes the backend answer SABR (the page's own path, no plain streams).
// --answer sabr makes the backend answer SABR (the page's own path, no plain streams).
// --settle MS waits that long after the page is complete before the final check.
// --account 1 signs in a Materialious account (a made-up master key) and answers
// GET /api/user/history/* with an encrypted entry after --history MS (default 0) at
// --historyProgress SECONDS (default 60); it reports when the player's time first moves there.
// --tv 1 loads the TV interface (a Tizen user agent, 1920 x 1080): the watch screen of src/lib/tv, whose
// title is the TV's own, and the details are waited for through the `details-ready` mark.
// A private browser profile is used: no account or synced setting is touched.
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { serialize } = await import('@macfja/serializer');
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? '/tmp/pw/node_modules/playwright-core');

const args = Object.fromEntries(
	process.argv
		.slice(2)
		.join(' ')
		.split('--')
		.filter(Boolean)
		.map((chunk) => {
			const [key, ...rest] = chunk.trim().split(/\s+/);
			return [key, rest.join(' ')];
		})
);
const mode = args.mode ?? 'mock';
const base = args.base ?? 'http://127.0.0.1:5808';
const video = args.video ?? 'jNQXAC9IVRw';
const fixtures = args.fixtures ?? '/tmp/r8/fixtures';
const delays = {
	plain: Number(args.plain ?? 650),
	details: Number(args.details ?? 9000),
	media: Number(args.media ?? 350),
	token: Number(args.token ?? 7600)
};
const runs = Number(args.runs ?? 1);
const account = args.account === '1';
const tv = args.tv === '1';
const TIZEN_UA =
	'Mozilla/5.0 (SMART-TV; LINUX; Tizen 5.5) AppleWebKit/537.36 (KHTML, like Gecko) 69.0.3497.106/5.5 TV Safari/537.36';
const historyDelay = Number(args.history ?? 0);
const historyProgress = Number(args.historyProgress ?? 60);
const sodiumLib = account
	? (
			await import(
				path.resolve(
					'node_modules/libsodium-wrappers-sumo/dist/modules-sumo-esm/libsodium-wrappers.mjs'
				)
			).catch(() => import('libsodium-wrappers-sumo'))
		).default
	: undefined;
if (sodiumLib) await sodiumLib.ready;
const accountKey = sodiumLib ? sodiumLib.randombytes_buf(32) : undefined;
function historyBody() {
	const seal = (text) => {
		const nonce = sodiumLib.randombytes_buf(sodiumLib.crypto_secretbox_NONCEBYTES);
		const cipher = sodiumLib.crypto_secretbox_easy(
			new TextEncoder().encode(text),
			nonce,
			accountKey
		);
		return [sodiumLib.to_base64(nonce), sodiumLib.to_base64(cipher)];
	};
	const field = (name, text) => {
		const [nonce, cipher] = seal(text);
		return { [`${name}Nonce`]: nonce, [`${name}Cipher`]: cipher };
	};
	return {
		...field('author', 'jawed'),
		...field('authorId', 'UC4QobU6STFB0P71PMvOGN5A'),
		...field('title', 'Me at the zoo'),
		...field('thumbnail', 'https://i.ytimg.com/vi/x/default.jpg'),
		...field('videoId', video),
		watched: new Date().toISOString(),
		lengthSeconds: 19,
		id: 'x',
		progress: historyProgress
	};
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const executablePath =
	process.env.PLAYWRIGHT_CHROMIUM ??
	path.join(
		homedir(),
		'.cache/ms-playwright',
		readdirSync(path.join(homedir(), '.cache/ms-playwright'))
			.filter((n) => n.startsWith('chromium-'))
			.sort()
			.at(-1),
		'chrome-linux64/chrome'
	);

// ---- prepare: the mock's media, made once with ffmpeg ------------------------------------------
// Fragmented mp4 with a global sidx, the shape of a YouTube itag 134/136/140 file: the init range
// is ftyp + moov, the index range the sidx after it.
if (mode === 'prepare') {
	const { execFileSync } = await import('node:child_process');
	mkdirSync(fixtures, { recursive: true });
	const flags = '+frag_keyframe+empty_moov+default_base_moof+global_sidx';
	const video = (size) => [
		'-f',
		'lavfi',
		'-i',
		`testsrc2=size=${size}:rate=30`,
		'-t',
		'10',
		'-c:v',
		'libx264',
		'-preset',
		'veryfast',
		'-g',
		'30',
		'-pix_fmt',
		'yuv420p'
	];
	const audio = [
		'-f',
		'lavfi',
		'-i',
		'sine=frequency=440:sample_rate=44100',
		'-t',
		'10',
		'-c:a',
		'aac',
		'-b:a',
		'96k'
	];
	const made = [
		{
			itag: 134,
			args: video('640x360'),
			mimeType: 'video/mp4; codecs="avc1.4D401E"',
			bitrate: 800000,
			width: 640,
			height: 360,
			fps: 30
		},
		{
			itag: 136,
			args: video('1280x720'),
			mimeType: 'video/mp4; codecs="avc1.4D401F"',
			bitrate: 2500000,
			width: 1280,
			height: 720,
			fps: 30
		},
		{
			itag: 140,
			args: audio,
			mimeType: 'audio/mp4; codecs="mp4a.40.2"',
			bitrate: 96000,
			audioSampleRate: 44100,
			audioChannels: 1
		}
	];
	const formats = [];
	for (const { args: input, ...format } of made) {
		const file = path.join(fixtures, `${format.itag}.mp4`);
		execFileSync('ffmpeg', [
			'-hide_banner',
			'-loglevel',
			'error',
			'-y',
			...input,
			'-movflags',
			flags,
			'-f',
			'mp4',
			file
		]);
		const data = readFileSync(file);
		const boxes = [];
		for (let at = 0; at < data.length;) {
			const size = data.readUInt32BE(at);
			boxes.push({ type: data.toString('latin1', at + 4, at + 8), start: at, end: at + size - 1 });
			at += size;
		}
		const moov = boxes.find((box) => box.type === 'moov');
		const sidx = boxes.find((box) => box.type === 'sidx');
		formats.push({
			...format,
			muxed: false,
			approxDurationMs: 10000,
			initRange: { start: 0, end: moov.end },
			indexRange: { start: sidx.start, end: sidx.end }
		});
	}
	writeFileSync(
		path.join(fixtures, 'media.json'),
		JSON.stringify({ seconds: 10, formats }, null, 1)
	);
	console.log(
		'prepared',
		formats
			.map(
				(f) => `${f.itag} init ${f.initRange.end} index ${f.indexRange.start}-${f.indexRange.end}`
			)
			.join(', ')
	);
	process.exit(0);
}

// ---- mock media: one fragmented mp4 per stream, made by ffmpeg, served with ranges -----------
const media =
	mode === 'mock' ? JSON.parse(readFileSync(path.join(fixtures, 'media.json'), 'utf8')) : undefined;
const bytes = (name) => readFileSync(path.join(fixtures, name));

function plainAnswer() {
	return {
		source: 'plain',
		client: 'VISIONOS',
		videoId: video,
		lengthSeconds: Number(args.length ?? media.seconds),
		expiresInSeconds: 21540,
		details: {
			title: 'Me at the zoo',
			author: 'jawed',
			channelId: 'UC4QobU6STFB0P71PMvOGN5A',
			viewCount: 1000,
			thumbnails: [{ url: 'https://i.ytimg.com/vi/x/default.jpg', width: 120, height: 90 }]
		},
		captionTracks: [
			{
				baseUrl: 'https://www.youtube.com/api/timedtext?v=x&lang=en',
				name: 'English',
				languageCode: 'en'
			}
		],
		formats: media.formats.map((format) => ({
			...format,
			url: `https://mock.googlevideo.test/videoplayback?itag=${format.itag}`
		}))
	};
}

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

async function installMock(page, log) {
	const t0 = () => Date.now();
	if (account) {
		// The account's other routes answer "nothing there", so the app keeps the signed-in state.
		await page.route('**/api/user/**', (route) =>
			route.fulfill({ status: 404, contentType: 'application/json', body: '{}' })
		);
		await page.route('**/api/user/isLoggedIn', (route) =>
			route.fulfill({ status: 200, contentType: 'application/json', body: 'true' })
		);
	}
	if (account)
		await page.route('**/api/user/history/**', async (route) => {
			log(`history ${route.request().method()}`);
			if (route.request().method() !== 'GET') return route.fulfill({ status: 200, body: '{}' });
			await sleep(historyDelay);
			return route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify(historyBody())
			});
		});
	if (tv)
		// The TV app reads the backend's config over the network (the web page has it built in).
		await page.route('**/api/config', (route) =>
			route.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({
					builtWithBackend: true,
					internalAuth: true,
					requireAuth: false,
					registrationAllowed: false,
					allowAnyProxy: false,
					captchaDisabled: true,
					quickConnect: true,
					requireCompanion: false
				})
			})
		);
	await page.route('**/api/plainPlayer/report', (route) =>
		route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
	);
	await page.route('**/api/plainPlayer', async (route) => {
		if (route.request().method() !== 'POST') return route.fallback();
		await sleep(delays.plain);
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify(
				args.answer === 'sabr'
					? { source: 'sabr', reason: 'mock', detail: 'forced' }
					: plainAnswer()
			)
		});
	});
	await page.route('**/api/poToken', async (route) => {
		await sleep(delays.token);
		return route.fulfill({ status: 200, contentType: 'text/plain', body: 'mockPoToken' });
	});
	await page.route('**/api/proxy/**', async (route) => {
		const request = route.request();
		if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
		const encoded = new URL(request.url()).pathname.replace(/^\/api\/proxy\//, '');
		let target;
		try {
			target = decodeURIComponent(encoded);
		} catch {
			target = encoded;
		}
		const url = new URL(target);
		const started = t0();
		if (url.hostname === 'mock.googlevideo.test') {
			const itag = url.searchParams.get('itag');
			const body = bytes(`${itag}.mp4`);
			const range = /bytes=(\d+)-(\d*)/.exec(request.headers().range ?? '');
			await sleep(delays.media);
			if (range) {
				const start = Number(range[1]);
				const end = range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
				log(`media itag ${itag} ${start}-${end}`);
				return route.fulfill({
					status: 206,
					headers: {
						...cors,
						'content-type': itag === '140' ? 'audio/mp4' : 'video/mp4',
						'content-range': `bytes ${start}-${end}/${body.length}`
					},
					body: body.subarray(start, end + 1)
				});
			}
			return route.fulfill({
				status: 200,
				headers: { ...cors, 'content-type': 'video/mp4' },
				body
			});
		}
		if (
			url.pathname.endsWith('/youtubei/v1/player') ||
			url.pathname.endsWith('/youtubei/v1/next')
		) {
			await sleep(delays.details);
			const file = url.pathname.endsWith('/player') ? 'player.json' : 'next.json';
			log(`${file} after ${t0() - started} ms`);
			return route.fulfill({
				status: 200,
				headers: { ...cors, 'content-type': 'application/json' },
				body: readFileSync(path.join(fixtures, file))
			});
		}
		if (url.pathname.includes('sw.js_data'))
			return route.fulfill({
				status: 200,
				headers: { ...cors, 'content-type': 'text/plain' },
				body: readFileSync(path.join(fixtures, 'swdata.txt'))
			});
		if (url.pathname.includes('iframe_api'))
			return route.fulfill({
				status: 200,
				headers: { ...cors, 'content-type': 'text/javascript' },
				body: readFileSync(path.join(fixtures, 'iframe.js'))
			});
		if (url.pathname.endsWith('base.js'))
			return route.fulfill({
				status: 200,
				headers: { ...cors, 'content-type': 'text/javascript' },
				body: readFileSync(path.join(fixtures, 'base.js'))
			});
		if (url.pathname.includes('timedtext')) {
			log('timedtext');
			return route.fulfill({
				status: 200,
				headers: { ...cors, 'content-type': 'text/vtt' },
				body: 'WEBVTT\n\n00:00.000 --> 01:00.000\nHello\n'
			});
		}
		log(`unmocked ${url.hostname}${url.pathname}`);
		return route.fulfill({
			status: 200,
			headers: { ...cors, 'content-type': 'application/json' },
			body: '{}'
		});
	});
}

async function capture(page) {
	mkdirSync(fixtures, { recursive: true });
	page.on('response', async (response) => {
		const raw = response.url();
		if (!raw.includes('/api/proxy/') && !raw.endsWith('/api/plainPlayer')) return;
		let target = raw;
		if (raw.includes('/api/proxy/'))
			target = decodeURIComponent(new URL(raw).pathname.replace(/^\/api\/proxy\//, ''));
		const url = new URL(target, raw);
		const save = (name) =>
			existsSync(path.join(fixtures, name)) && !args.overwrite
				? undefined
				: response
						.body()
						.then((body) => {
							writeFileSync(path.join(fixtures, name), body);
							console.log('captured', name, body.length, 'bytes');
						})
						.catch(() => {});
		if (raw.endsWith('/api/plainPlayer')) save('live-plain.json');
		else if (url.pathname.endsWith('/youtubei/v1/player')) save('player.json');
		else if (url.pathname.endsWith('/youtubei/v1/next')) save('next.json');
		else if (url.pathname.includes('sw.js_data')) save('swdata.txt');
		else if (url.pathname.includes('iframe_api')) save('iframe.js');
		else if (url.pathname.endsWith('base.js')) save('base.js');
		else if (url.hostname.endsWith('youtube.com')) console.log('youtube request', url.pathname);
	});
}

const browser = await chromium.launch({
	executablePath,
	args: ['--autoplay-policy=no-user-gesture-required']
});

async function once(runIndex) {
	const context = await browser.newContext({
		viewport: tv ? { width: 1920, height: 1080 } : { width: 1280, height: 800 },
		userAgent: tv ? TIZEN_UA : undefined,
		serviceWorkers: 'block'
	});
	await context.addInitScript(
		(entries) => {
			for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
			sessionStorage.setItem('picked', '1');
		},
		{
			backendInUse: serialize('yt'),
			newInterface: serialize(true),
			youTubeJsAlways: serialize(true),
			// The TV app names its backend (the packaged page has no origin of its own).
			...(tv ? { materialiousBackendUrl: serialize(base) } : {})
		}
	);
	if (account) {
		// Sign in through the app's own store, so the key is stored in the format it reads.
		const boot = await context.newPage();
		await installMock(boot, () => {});
		await boot.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
		await boot.evaluate(async (key) => {
			const { rawMasterKeyStore, authTokenStore } = await import('/src/lib/store.ts');
			rawMasterKeyStore.set(key);
			authTokenStore.set('t');
		}, sodiumLib.to_base64(accountKey));
		await boot.close();
	}
	const page = await context.newPage();
	if (args.dbgStorage)
		await page.addInitScript(() => {
			const remove = Storage.prototype.removeItem;
			Storage.prototype.removeItem = function (key) {
				if (key === 'rawMasterKey')
					console.log(
						'[DBG] removeItem rawMasterKey',
						new Error().stack.split('\n').slice(2, 6).join(' | ')
					);
				return remove.call(this, key);
			};
			const set = Storage.prototype.setItem;
			Storage.prototype.setItem = function (key, value) {
				if (key === 'rawMasterKey')
					console.log('[DBG] setItem rawMasterKey', String(value).slice(0, 8));
				return set.call(this, key, value);
			};
		});
	if (Number(args.cpu ?? 1) > 1) {
		const client = await context.newCDPSession(page);
		await client.send('Emulation.setCPUThrottlingRate', { rate: Number(args.cpu) });
	}
	const logs = [];
	const log = (message) => logs.push(`${Date.now() - began} ${message}`);
	let began = Date.now();
	page.on('console', (message) => {
		const text = message.text();
		if (args.console && runIndex === 0 && /error|warn|Error|fail/i.test(message.type() + text))
			console.log('  page:', text.slice(0, 300));
		if (/\[Startup\]|\[Plain\]|\[Watch\]/.test(text) && runIndex === 0 && args.verbose)
			console.log('  ', text.slice(0, 200));
	});
	if (args.console)
		page.on('response', (response) => {
			if (response.status() >= 400) console.log('  page: HTTP', response.status(), response.url().slice(0, 140));
		});
	if (mode === 'mock') await installMock(page, log);
	else await capture(page);
	await page.addInitScript(() => {
		window.__lt = [];
		new PerformanceObserver((list) => {
			for (const entry of list.getEntries()) window.__lt.push([entry.startTime, entry.duration]);
		}).observe({ type: 'longtask', buffered: true });
		window.__shifts = [];
		// The playhead's first move, read from the page, for a build that has no start-up marks.
		window.__fp = 0;
		setInterval(() => {
			const video = document.querySelector('video');
			if (!window.__fp && video && video.currentTime > 0.05) window.__fp = Math.round(performance.now());
		}, 50);
		window.__resumed = null;
		if (/trace/.test(location.search) || window.__traceBlob) {
			// unused
		}
		const originalFetch = window.fetch;
		window.fetch = function (input, init) {
			const url = typeof input === 'string' ? input : input?.url ?? String(input);
			if (url.startsWith('blob:')) {
				const t = performance.now();
				console.log(`[Watch] blob fetch start ${Math.round(t)} ${url.slice(-12)} init=${JSON.stringify({ ...init, signal: !!init?.signal, headers: init?.headers && Object.fromEntries(new Headers(init.headers)) })} req=${typeof input === 'string' ? 'str' : JSON.stringify({ mode: input.mode, cred: input.credentials, method: input.method })}`);
				return originalFetch.apply(this, arguments).then((r) => (console.log(`[Watch] blob fetch response ${Math.round(performance.now())} ${r.status}`), r), (e) => { console.log(`[Watch] blob fetch FAILED ${Math.round(performance.now())} ${e?.name} ${e?.message}`); throw e; });
			}
			return originalFetch.apply(this, arguments);
		};
		const open = XMLHttpRequest.prototype.open;
		XMLHttpRequest.prototype.open = function (method, url) {
			if (String(url).startsWith('blob:')) {
				console.log(`[Watch] blob xhr open ${Math.round(performance.now())}`);
				this.addEventListener('loadend', () => console.log(`[Watch] blob xhr end ${Math.round(performance.now())}`));
			}
			return open.apply(this, arguments);
		};
		setInterval(() => {
			const video = document.querySelector('video');
			if (!window.__resumed && document.body?.innerText.includes('Resumed at'))
				window.__resumed = { notice: true, time: video?.currentTime };
		}, 50);
		new PerformanceObserver((list) => {
			for (const entry of list.getEntries())
				if (!entry.hadRecentInput) window.__shifts.push(entry.value);
		}).observe({ type: 'layout-shift', buffered: true });
	});
	await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
	await page.waitForLoadState('networkidle').catch(() => {});
	began = Date.now();
	let profiler;
	if (args.profile) {
		profiler = await context.newCDPSession(page);
		await profiler.send('Profiler.enable');
		await profiler.send('Profiler.setSamplingInterval', { interval: 200 });
		await profiler.send('Profiler.start');
	}
	await page.goto(`${base}/watch/${video}`, { waitUntil: 'domcontentloaded' });
	const deadline = began + 60_000;
	let marks = [];
	let title = 0;
	let early = false;
	while (Date.now() < deadline) {
		if (args.early && !early && Date.now() - began > Number(args.early)) {
			early = true;
			await page.screenshot({ path: args.earlyShot ?? '/tmp/r8/early.png' });
		}
		marks = await page.evaluate((id) => window.__startup?.[id] ?? [], video).catch(() => marks);
		if (!title) {
			const text = await page
				.evaluate(
					(isTv) =>
						document
							.querySelector(isTv ? '.tv-watch-title' : 'h1:not(.sr-only)')
							?.textContent?.trim() ?? '',
					tv
				)
				.catch(() => '');
			if (text.length > 3) title = Date.now() - began;
		}
		if (
			marks.some((mark) => mark.stage === 'first-frame') &&
			marks.some((mark) => mark.stage === (tv ? 'details-ready' : 'page-ready'))
		)
			break;
		if (tv && !marks.length && Date.now() - began > 25_000) break;
		await sleep(100);
	}
	await sleep(Number(args.settle ?? 0));
	if (profiler) {
		const { profile } = await profiler.send('Profiler.stop');
		// Self time per function inside the window --from..--to ms after the page opened.
		const from = Number(args.from ?? 0) * 1e6;
		const to = Number(args.to ?? 1e9) * 1e6;
		const byId = new Map(profile.nodes.map((n) => [n.id, n]));
		const self = new Map();
		let at = profile.startTime;
		profile.samples.forEach((id, i) => {
			at += profile.timeDeltas[i];
			const rel = at - profile.startTime;
			if (rel < from || rel > to) return;
			const f = byId.get(id).callFrame;
			const key = `${f.functionName || '(anon)'} ${f.url.split('/').pop().slice(0, 40)}:${f.lineNumber}`;
			self.set(key, (self.get(key) ?? 0) + profile.timeDeltas[i]);
		});
		const rows = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 14);
		console.log('PROFILE self ms in window:');
		for (const [k, v] of rows) console.log(String(Math.round(v / 1000)).padStart(6), k);
	}
	const history = await page
		.evaluate(
			(id) =>
				new Promise((resolve) => {
					const open = indexedDB.open('materialious');
					open.onerror = () => resolve(null);
					open.onsuccess = () => {
						try {
							const request = open.result
								.transaction('watchHistory')
								.objectStore('watchHistory')
								.get(id);
							request.onsuccess = () =>
								resolve(
									request.result && { title: request.result.title, author: request.result.author }
								);
							request.onerror = () => resolve(null);
						} catch {
							resolve(null);
						}
					};
				}),
			video
		)
		.catch(() => null);
	const state = await page
		.evaluate(() => {
			const element = document.querySelector('video');
			const area = document.querySelector('video')?.getBoundingClientRect();
			return {
				readyState: element?.readyState,
				time: element?.currentTime,
				firstPlayheadMove: window.__fp,
				resumedNotice: window.__resumed,
				error: element?.error?.code ?? null,
				h1: (document.querySelector('.tv-watch-title') ?? document.querySelector('h1:not(.sr-only)'))?.textContent
					?.trim()
					.slice(0, 40),
				related: document.querySelectorAll('[data-slot="watch"] a[href*="/watch/"]').length,
				captionShown: document.body.innerText.includes('Hello'),
				playerBox: area
					? [
							Math.round(area.x),
							Math.round(area.y),
							Math.round(area.width),
							Math.round(area.height)
						]
					: null,
				longTasksMs: Math.round(window.__lt.reduce((sum, [, d]) => sum + d, 0)),
				shift: Math.round(window.__shifts.reduce((sum, value) => sum + value, 0) * 1000) / 1000
			};
		})
		.catch(() => null);
	if (args.shot) await page.screenshot({ path: args.shot });
	if (args.logs) console.log(logs.join('\n'));
	await context.close();
	return { marks, title, state: { ...state, history } };
}

const results = [];
for (let run = 0; run < runs; run++) results.push(await once(run));
const stages = [...new Set(results.flatMap((r) => r.marks.map((m) => m.stage)))];
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const row = Object.fromEntries(
	stages.map((stage) => [
		stage,
		median(
			results.map((r) => r.marks.find((m) => m.stage === stage)?.ms).filter((v) => v !== undefined)
		)
	])
);
row.title = median(results.map((r) => r.title));
console.log(
	JSON.stringify({ mode, base, runs, delays, medianMs: row, last: results.at(-1).state }, null, 1)
);
await browser.close();
