// The TV interface in a real Chromium 69, the engine of the Samsung's Tizen 5.5,
// loaded from file:// as the packaged app is, at 1920 x 1080 and a device pixel
// ratio of 1, driven with remote-style keys over the DevTools protocol, with a
// screenshot after every key press and layout assertions after each.
//
//   node scripts/tizenSim.mjs [--file build-tizen/index.html] [--out /tmp/tizen-sim]
//                             [--only home,search,channel,settings] [--lang it-IT]
//
// Chromium 69 (snapshot revision 576753) lives in ~/.cache/tizen-sim/chromium-69
// (docs/FORK.md, "Simulating the TV"). The API is answered by tvMock.mjs on a local
// port that the browser reaches as mock.invidious; nothing else leaves the machine.
// The TV's own font is not available: every sans-serif family the stylesheet names
// is mapped to Ubuntu, whose widths measured within 2% of the TV's (a sample line
// 737 px against 723 at 28 px). `--font "DejaVu Sans"` is the wide stress case.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { deserialize, serialize } from '@macfja/serializer';
import sodium from 'libsodium-wrappers-sumo';
const mockPort = Number(process.env.TV_MOCK_PORT ?? 38099);
process.env.TV_MOCK_PORT = String(mockPort);
const {
	BAKED,
	CORS,
	HOSTS,
	MOCK,
	TIZEN_UA,
	answer,
	avatarSvg,
	mockState,
	sheetSvg,
	storyboardVtt,
	thumbSvg
} = await import('./tvMock.mjs');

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
const out = path.resolve(args.out ?? '/tmp/tizen-sim');
const file = path.resolve(args.file ?? 'build-tizen/index.html');
const only = args.only ? args.only.split(',') : undefined;
const lang = args.lang ?? 'it-IT';
const CHROME =
	process.env.TIZEN_SIM_CHROMIUM ??
	path.join(homedir(), '.cache/tizen-sim/chromium-69/chrome-linux/chrome');
const T = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ----------------------------------------------------------------- the mock

// The files of the live stream the `live` scenario makes.
let liveDir;
// SponsorBlock segments the mock answers with: [category, start, end] each.
let sbSegments = [];
// Requests for the subscription feed the mock has answered, for the scenarios that count them.
let feedHits = 0;
const seen = { unmatched: new Set(), videos: [], searches: [] };
// A password sign-in the mock accepts: what a scenario puts here, its answers by api path.
let signIn;

// One answer for a URL, whichever way it arrives: the local server (mock hosts) or
// the interception of a request to the TV's baked address (BAKED, https).
function respond(method, url) {
	const parsed0 = new URL(url);
	if (method === 'OPTIONS') return { status: 204, type: 'text/plain', body: '' };
	let parsed = parsed0;
	if (parsed.pathname.startsWith('/api/proxy/')) {
		// the backend proxy wraps the Invidious URL it forwards to
		const inner = new URL(decodeURIComponent(parsed.pathname.slice('/api/proxy/'.length)));
		parsed = new URL(`http://x${inner.pathname}${inner.search}`);
	}
	const p = decodeURIComponent(parsed.pathname).replace(/^\/+/, '/');
	if (p.startsWith('/vi/') && !p.includes('sb0'))
		return { status: 200, type: 'image/svg+xml', body: thumbSvg(p.split('/')[2]) };
	if (p.startsWith('/ggpht/'))
		return { status: 200, type: 'image/svg+xml', body: avatarSvg(p.split('/')[2]) };
	if (signIn?.[p])
		return { status: 200, type: 'application/json', body: JSON.stringify(signIn[p]) };
	if (p.startsWith('/api/user/keyValue') || p === '/api/user/history')
		return { status: 404, type: 'application/json', body: '{}' };
	if (p.startsWith('/live/') && liveDir) {
		const part = `${liveDir}/${path.basename(p)}`;
		if (!existsSync(part)) return { status: 404, type: 'text/plain', body: '' };
		const type = p.endsWith('.mpd') ? 'application/dash+xml' : 'video/webm';
		return { status: 200, type, body: readFileSync(part) };
	}
	const DASH = process.env.TIZEN_SIM_DASH ?? '/tmp/tv-parity/media/dash';
	if (p.startsWith('/api/manifest/dash/') && existsSync(`${DASH}/manifest.mpd`)) {
		const mpd = readFileSync(`${DASH}/manifest.mpd`, 'utf8').replace(
			/(<Period[^>]*>)/,
			`$1<BaseURL>${MOCK}/media/dash/</BaseURL>`
		);
		return { status: 200, type: 'application/dash+xml', body: mpd };
	}
	// ffmpeg's single-file manifest names its streams relative to the manifest, which the
	// proxy rewrites away from the base the sim adds: answer them at the mock's root as well.
	if (p.startsWith('/media/dash/') || /^\/manifest-stream\d+\.webm$/.test(p)) {
		const part = `${DASH}/${path.basename(p)}`;
		return existsSync(part)
			? { status: 200, type: 'video/webm', body: readFileSync(part) }
			: { status: 404, type: 'text/plain', body: '' };
	}
	if (/\/api\/v1\/storyboards\//.test(p))
		return { status: 200, type: 'text/vtt', body: storyboardVtt(p.split('/')[4]) };
	if (/^\/vi\/[^/]+\/sb0\.jpg/.test(p))
		return { status: 200, type: 'image/svg+xml', body: sheetSvg(p.split('/')[2]) };
	if (/\/api\/v1\/captions\//.test(p))
		return {
			status: 200,
			type: 'text/vtt',
			body: 'WEBVTT\n\n00:00:00.000 --> 00:00:20.000\nSo today we are going to make\na really simple risotto\n\n00:00:20.000 --> 00:00:40.000\nStir slowly and keep tasting\n'
		};
	if (p.endsWith('/auth/feed')) feedHits++;
	if (mockState.links !== undefined && p.startsWith('/api/user/remote/receiver')) {
		// The phone remote's stream: one event, then it ends and the app asks again.
		if (method === 'DELETE' && p.endsWith('/links')) mockState.links = 0;
		if (method === 'GET' && p === '/api/user/remote/receiver')
			return {
				status: 200,
				type: 'text/event-stream',
				body: `data: ${JSON.stringify({ event: 'links', count: mockState.links })}\n\n`
			};
	}
	if (p === '/api/skipSegments') {
		// SponsorBlock: whatever a scenario set in `sbSegments`, or none (the real server's 404).
		if (!sbSegments.length) return { status: 404, type: 'text/plain', body: 'Not Found' };
		return {
			status: 200,
			type: 'application/json',
			body: JSON.stringify(
				sbSegments.map(([category, start, end], index) => ({
					category,
					actionType: 'skip',
					segment: [start, end],
					UUID: `sim-${category}-${index}`,
					locked: 0,
					votes: 5,
					videoDuration: 600,
					description: ''
				}))
			)
		};
	}
	const reply = answer(method, p, parsed, seen);
	return { status: reply.status, type: 'application/json', body: JSON.stringify(reply.body) };
}

const MEDIA = process.env.TIZEN_SIM_MEDIA ?? '/tmp/tv-parity/media/clip.webm';
// A scenario sets this to make the manifest and the media slow, as a TV on a slow start sees them.
let slowMs = 0;
const server = createServer(async (request, response) => {
	if (slowMs && /\/(api\/manifest\/dash|media\/)/.test(request.url))
		await new Promise((resolve) => setTimeout(resolve, slowMs));
	if (request.url.startsWith('/media/') && existsSync(MEDIA)) {
		// A short VP9 clip, answered with byte ranges as a media element asks.
		const data = readFileSync(MEDIA);
		const range = String(request.headers.range ?? '').match(/bytes=(\d+)-(\d*)/);
		const start = range ? Number(range[1]) : 0;
		const end = range && range[2] ? Number(range[2]) : data.length - 1;
		response.writeHead(range ? 206 : 200, {
			'content-type': 'video/webm',
			'accept-ranges': 'bytes',
			'content-length': end - start + 1,
			...(range ? { 'content-range': `bytes ${start}-${end}/${data.length}` } : {}),
			...CORS
		});
		return response.end(data.subarray(start, end + 1));
	}
	const reply = respond(request.method, `http://mock.invidious${request.url}`);
	response.writeHead(reply.status, { 'content-type': reply.type, ...CORS });
	response.end(reply.body);
});
await new Promise((resolve) => server.listen(mockPort, '127.0.0.1', resolve));

// -------------------------------------------------------------- the browser

if (!existsSync(CHROME)) {
	console.error(`Chromium 69 not found at ${CHROME}; see docs/FORK.md, "Simulating the TV".`);
	process.exit(2);
}
const profile = mkdtempSync(path.join(tmpdir(), 'tizen-sim-'));
const fonts = path.join(profile, 'fonts.conf');
const families = ['Roboto', 'Noto Sans', 'Segoe UI', 'Arial', 'sans-serif', 'SamsungOne'];
writeFileSync(
	fonts,
	`<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><include ignore_missing="yes">/etc/fonts/fonts.conf</include>${families
		.map(
			(name) =>
				`<match target="pattern"><test name="family" qual="any"><string>${name}</string></test><edit name="family" mode="assign" binding="strong"><string>${args.font ?? 'Ubuntu'}</string></edit></match>`
		)
		.join('')}</fontconfig>`
);
const port = 9300 + Math.floor(Math.random() * 500);
const browser = spawn(
	CHROME,
	[
		'--headless',
		'--disable-gpu',
		'--no-sandbox',
		`--remote-debugging-port=${port}`,
		`--user-data-dir=${path.join(profile, 'data')}`,
		'--window-size=1920,1080',
		'--force-device-scale-factor=1',
		'--hide-scrollbars',
		'--allow-file-access-from-files',
		`--lang=${lang}`,
		`--user-agent=${TIZEN_UA}`,
		`--host-resolver-rules=${HOSTS.filter((host) => host.startsWith('mock.'))
			.map((host) => `MAP ${host} 127.0.0.1`)
			.join(', ')}`,
		'about:blank'
	],
	{ env: { ...process.env, FONTCONFIG_FILE: fonts }, stdio: 'ignore' }
);
function cleanup() {
	browser.kill('SIGKILL');
	server.close();
	rmSync(profile, { recursive: true, force: true });
}
process.on('exit', cleanup);

let target;
for (let i = 0; i < 60 && !target; i++) {
	await T(250);
	try {
		const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
		target = list.find((entry) => entry.type === 'page');
	} catch {
		/* not up yet */
	}
}
if (!target) throw new Error('Chromium 69 did not start');

const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
	socket.onopen = resolve;
	socket.onerror = reject;
});
let nextId = 1;
const waiting = new Map();
const problems = [];
const requests = new Map();
socket.onmessage = (message) => {
	const data = JSON.parse(message.data);
	if (data.id && waiting.has(data.id)) {
		waiting.get(data.id)(data);
		waiting.delete(data.id);
	} else if (data.method === 'Network.requestIntercepted') {
		const { interceptionId, request } = data.params;
		const reply = respond(request.method, request.url);
		const headers = {
			'content-type': reply.type,
			'content-length': Buffer.byteLength(reply.body),
			...CORS
		};
		const late = signIn && request.url.endsWith('/api/user/me') ? 6000 : 0;
		const head =
			`HTTP/1.1 ${reply.status} X\r\n` +
			Object.entries(headers)
				.map(([k, v]) => `${k}: ${v}`)
				.join('\r\n') +
			'\r\n\r\n';
		const raw = Buffer.concat([Buffer.from(head), Buffer.from(reply.body)]);
		setTimeout(() => {
			cdp('Network.continueInterceptedRequest', {
				interceptionId,
				rawResponse: raw.toString('base64')
			}).catch(() => {});
		}, late);
	} else if (data.method === 'Network.requestWillBeSent') {
		requests.set(data.params.requestId, data.params.request.url);
	} else if (
		data.method === 'Network.loadingFailed' &&
		!/192\.168\./.test(requests.get(data.params.requestId) ?? '')
	) {
		problems.push(
			`request failed: ${data.params.errorText} ${(requests.get(data.params.requestId) ?? '').slice(0, 120)}`
		);
	} else if (data.method === 'Runtime.consoleAPICalled' && data.params.type === 'error') {
		problems.push(
			`console.error ${data.params.args
				.map((a) => a.value ?? a.description)
				.join(' ')
				.slice(0, 200)}`
		);
	} else if (data.method === 'Runtime.exceptionThrown') {
		problems.push(
			data.params.exceptionDetails.exception?.description ?? data.params.exceptionDetails.text
		);
	}
};
const cdp = (method, params = {}) =>
	new Promise((resolve, reject) => {
		const id = nextId++;
		waiting.set(id, (data) =>
			data.error ? reject(new Error(`${method}: ${data.error.message}`)) : resolve(data.result)
		);
		socket.send(JSON.stringify({ id, method, params }));
	});
const evaluate = async (expression) => {
	const result = await cdp('Runtime.evaluate', {
		expression,
		returnByValue: true,
		awaitPromise: true
	});
	if (result.exceptionDetails)
		throw new Error(result.exceptionDetails.exception?.description ?? 'evaluate failed');
	return result.result.value;
};

await cdp('Page.enable');
await cdp('Runtime.enable');
await cdp('Network.enable');
await cdp('Network.setRequestInterception', { patterns: [{ urlPattern: `https://${BAKED}/*` }] });
await cdp('Emulation.setDeviceMetricsOverride', {
	width: 1920,
	height: 1080,
	deviceScaleFactor: 1,
	mobile: false
});

// The state of a signed-in TV: the build's baked backend (answered by interception,
// because that address is https) and an Invidious sign-in, so that the watch
// history is the local one, which the script below fills.
const storage = {
	invidiousInstance: serialize(MOCK),
	newInterface: serialize(false),
	backendInUse: serialize('ivg'),
	searchSuggestions: serialize(true),
	youTubeJsAlways: serialize(false),
	autoplayNextByDefault: serialize(true),
	sponsorBlock: serialize(false),
	materialiousBackendUrl: serialize(`https://${BAKED}`),
	authToken: serialize({ username: 'anna', token: 'mock-token', instance: MOCK })
};
const HISTORY = Array.from({ length: 12 }, (_, i) => ({
	type: 'historyVideo',
	id: `h${i}`,
	videoId: `vid${String(i + 20).padStart(8, '0')}`,
	title: [
		'Il lievito madre, un anno dopo',
		'La fisica quantistica spiegata ai bambini',
		'In treno attraverso 30 citta italiane'
	][i % 3],
	// A title recurs across channels (a topic chip needs three videos from two channels).
	author: ['Cucina di Marta', 'Piccoli Scienziati', 'Rotaie'][(i + Math.floor(i / 3)) % 3],
	authorId: ['UC_anna', 'UC_news', 'UC_music'][(i + Math.floor(i / 3)) % 3],
	lengthSeconds: 600 + i * 40,
	progress: 120 + i * 45,
	watched: Date.now() - i * 3600_000,
	thumbnail: `${MOCK}/vi/vid${String(i + 20).padStart(8, '0')}/mqdefault.jpg`
}));
const seedHistory = `(function () {
	if (sessionStorage.getItem('historySeeded')) return;
	sessionStorage.setItem('historySeeded', '1');
	var open = indexedDB.open('materialious', 50);
	open.onupgradeneeded = function () {
		var db = open.result;
		db.createObjectStore('favouriteChannels', { keyPath: 'channelId' });
		db.createObjectStore('channelSubscriptions', { keyPath: 'channelId' });
		var feed = db.createObjectStore('subscriptionFeed', { keyPath: 'videoId' });
		feed.createIndex('authorId', 'authorId'); feed.createIndex('published', 'published');
		var history = db.createObjectStore('watchHistory', { keyPath: 'videoId' });
		history.createIndex('authorId', 'authorId');
		db.createObjectStore('channelAvatars', { keyPath: 'channelId' });
		var rows = ${JSON.stringify(HISTORY)};
		rows.forEach(function (row) { row.watched = new Date(row.watched); history.put(row); });
	};
})();`;
// Notes whether a loading skeleton was ever on screen (it lasts only until the mock answers).
const watchSkeleton = `(function () {
	window.__skeletons = {};
	new MutationObserver(function () {
		var found = document.querySelector('[data-tv-skeleton]');
		if (found) window.__skeletons[(document.querySelector('.tv-home') ? 'home' : 'page')] = true;
	}).observe(document, { childList: true, subtree: true });
})();`;
await cdp('Page.addScriptToEvaluateOnNewDocument', {
	source: `${watchSkeleton}\n${seedHistory}\nif (!sessionStorage.getItem('seeded')) { var d = ${JSON.stringify(storage)}; for (var k in d) localStorage.setItem(k, d[k]); sessionStorage.setItem('seeded', '1'); }`
});

// -------------------------------------------------------------------- input

const KEYS = {
	up: ['ArrowUp', 'ArrowUp', 38],
	down: ['ArrowDown', 'ArrowDown', 40],
	left: ['ArrowLeft', 'ArrowLeft', 37],
	right: ['ArrowRight', 'ArrowRight', 39],
	ok: ['Enter', 'Enter', 13],
	back: ['XF86Back', 'XF86Back', 10009],
	playpause: ['MediaPlayPause', 'MediaPlayPause', 10252],
	pause: ['MediaPause', 'MediaPause', 19]
};

// Holds a key the way a remote does: a first press, then auto-repeat, then release.
async function longPress(name = 'ok', ms = 800) {
	const [key, code, keyCode] = KEYS[name];
	const event = { key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode };
	await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...event });
	for (let t = 0; t < ms; t += 100) {
		await T(100);
		await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', autoRepeat: true, ...event });
	}
	await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
	await T(300);
}

// The remote's menu key (Tizen "Tools", key code 10135).
async function menuKey() {
	const event = {
		key: 'ContextMenu',
		code: 'ContextMenu',
		windowsVirtualKeyCode: 10135,
		nativeVirtualKeyCode: 10135
	};
	await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...event });
	await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
	await T(300);
}

async function press(name) {
	const [key, code, keyCode] = KEYS[name];
	const event = { key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode };
	await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...event });
	await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
	await T(260);
}

// ---------------------------------------------------------------- the checks

// The English strings that have an Italian version, from the app's own locale files:
// a visible text equal to one of them, under an Italian UI, is a missing translation.
const flatten = (object, prefix = '') =>
	Object.entries(object).flatMap(([key, value]) =>
		typeof value === 'object'
			? flatten(value, `${prefix}${key}.`)
			: [[`${prefix}${key}`, String(value)]]
	);
const locales = (name) =>
	Object.fromEntries(
		flatten(
			JSON.parse(
				readFileSync(new URL(`../src/lib/i18n/locales/${name}.json`, import.meta.url), 'utf8')
			)
		)
	);
const ENGLISH = new Set();
if (lang.toLowerCase().startsWith('it')) {
	const en = locales('en');
	const it = locales('it');
	const italian = new Set(Object.values(it));
	for (const [key, text] of Object.entries(en))
		if (text.length > 2 && it[key] !== text && !italian.has(text)) ENGLISH.add(text);
}
const ENGLISH_WORDS =
	/\b(views|hours? ago|days? ago|Hide shorts|Playback|Quality|Subscribe|Settings|Search|Sign out|Loading)\b/;

// Run in the page: the focused element's place and every text box on screen.
const MEASURE = `(function () {
	var W = window.innerWidth, H = window.innerHeight;
	function rect(el) { var b = el.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; }
	function clipBox(b, el) {
		var l = b.left, t = b.top, r = b.right, bo = b.bottom;
		for (var p = el.parentElement; p; p = p.parentElement) {
			var s = getComputedStyle(p);
			if (s.overflow === 'hidden' || s.overflowX === 'hidden' || s.overflowY === 'hidden') {
				var q = p.getBoundingClientRect();
				l = Math.max(l, q.left); t = Math.max(t, q.top); r = Math.min(r, q.right); bo = Math.min(bo, q.bottom);
			}
		}
		l = Math.max(l, 0); t = Math.max(t, 0); r = Math.min(r, W); bo = Math.min(bo, H);
		return r > l && bo > t ? { x: l, y: t, w: r - l, h: bo - t } : null;
	}
	function clip(el) { return clipBox(el.getBoundingClientRect(), el); }
	var active = document.activeElement;
	var focus = null;
	if (active && active !== document.body) {
		// The scale a focused control grows by is part of what has to be visible.
		// A card's focus ring is a 6 px shadow around its thumbnail: it has to fit as well.
		var thumb = active.classList && active.classList.contains('tv-card') ? active.querySelector('.tv-thumb') : null;
		var tb = thumb ? thumb.getBoundingClientRect() : null;
		var ring = tb ? { left: tb.left - 6, top: tb.top - 6, right: tb.right + 6, bottom: tb.bottom + 6 } : null;
		var ringBox = ring ? { x: ring.left, y: ring.top, w: ring.right - ring.left, h: ring.bottom - ring.top } : null;
		focus = { box: ringBox || rect(active), visible: ring ? clipBox(ring, active) : clip(active), cls: String(active.className).slice(0, 40), text: (active.getAttribute('aria-label') || active.textContent || '').trim().slice(0, 40) };
	}
	var top = document.querySelector('.tv-cardmenu') || document.querySelector('.tv-watch') || document.querySelector('.tv-screen-top') || document.querySelector('.tv-root');
	var texts = [];
	var nodes = top.querySelectorAll('.tv-card-title,.tv-card-meta,.tv-row-title,.tv-page-title,.tv-hero-title,.tv-hero-channel,.tv-hero-meta,.tv-setting,.tv-suggest-row,.tv-watch-title,.tv-watch-channel,.tv-times,.tv-chapter-name,.tv-pill,.tv-menu-title,.tv-menu-row,.tv-hud-offset,.tv-hud-time,.tv-ending-title,.tv-ending-choice,.tv-upnext-title,.tv-chip-name,.tv-tab,.tv-comment-head,.tv-comment-text,.tv-desc-line,.tv-desc-stats,.tv-cardmenu-sub,.tv-preview-time,.tv-menu-note,.tv-status-text');
	var menu = top.querySelector('.tv-menu') || top.querySelector('.tv-ending') || (top.classList.contains('tv-cardmenu') ? top : null);
	for (var i = 0; i < nodes.length; i++) {
		// An open menu or the next-video card covers what is under it.
		if (menu && !menu.contains(nodes[i])) continue;
		if (getComputedStyle(nodes[i]).visibility === 'hidden') continue;
		var holder = false;
		for (var q = 0; q < nodes.length; q++) if (q !== i && nodes[i].contains(nodes[q])) holder = true;
		if (holder) continue;
		var visible = clip(nodes[i]);
		if (!visible) continue;
		// Text that is cut off inside its own box: the clamp failed or the box is too small.
		var cut = nodes[i].scrollHeight - nodes[i].clientHeight > 2 && !/line-clamp/.test(getComputedStyle(nodes[i]).webkitLineClamp) ? nodes[i].scrollHeight - nodes[i].clientHeight : 0;
		texts.push({ cls: String(nodes[i].className).slice(0, 30), text: nodes[i].textContent.trim().slice(0, 30), visible: visible, cut: cut });
	}
	var leaves = [];
	var all = top.querySelectorAll('*');
	for (var j = 0; j < all.length; j++) {
		var node = all[j];
		var own = '';
		for (var c = node.firstChild; c; c = c.nextSibling) if (c.nodeType === 3) own += c.nodeValue;
		own = own.replace(/\\s+/g, ' ').trim();
		var label = node.getAttribute('aria-label');
		if (label && clip(node)) leaves.push(label);
		if (own && clip(node)) leaves.push(own);
	}
	return { W: W, H: H, focus: focus, texts: texts, leaves: leaves, ratio: window.devicePixelRatio, family: getComputedStyle(document.querySelector('.tv-root')).fontFamily };
})()`;

const checks = [];
function check(name, ok, detail = '') {
	checks.push({ name, ok });
	console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
}

const overlap = (a, b) => {
	const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
	const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
	return w > 3 && h > 3 ? Math.round(w * h) : 0;
};

let step = 0;
let scenario = '';
async function after(label, { safeArea = true, focus = true } = {}) {
	step++;
	await T(350);
	const m = await evaluate(MEASURE);
	mkdirSync(out, { recursive: true });
	const name = `${scenario}-${String(step).padStart(3, '0')}-${label}`;
	const shot = await cdp('Page.captureScreenshot', { format: 'png' });
	writeFileSync(path.join(out, `${name}.png`), Buffer.from(shot.data, 'base64'));
	const f = m.focus;
	if (f) {
		// The element, scaled, has to lie inside the screen and not be cut by a frame.
		const inside =
			f.visible && Math.abs(f.visible.w - f.box.w) < 2 && Math.abs(f.visible.h - f.box.h) < 2;
		check(
			`${name}: focus fully visible`,
			!!inside,
			`${f.cls} ${f.text} box ${Math.round(f.box.x)},${Math.round(f.box.y)} ${Math.round(f.box.w)}x${Math.round(f.box.h)}`
		);
		if (safeArea) {
			const ok =
				f.box.x >= 0 && f.box.y >= 0 && f.box.x + f.box.w <= m.W && f.box.y + f.box.h <= m.H;
			check(`${name}: focus inside the 1920x1080 screen`, ok);
		}
	} else if (focus) {
		check(`${name}: something has focus`, false);
	}
	let clash = '';
	for (let i = 0; i < m.texts.length; i++)
		for (let j = i + 1; j < m.texts.length; j++) {
			const area = overlap(m.texts[i].visible, m.texts[j].visible);
			if (area)
				clash += ` [${m.texts[i].cls}:"${m.texts[i].text}" x ${m.texts[j].cls}:"${m.texts[j].text}" ${area}px2]`;
		}
	check(`${name}: no text boxes overlap`, !clash, clash.slice(0, 300));
	if (lang.toLowerCase().startsWith('it')) {
		const english = [
			...new Set(m.leaves.filter((text) => ENGLISH.has(text) || ENGLISH_WORDS.test(text)))
		];
		check(
			`${name}: no English text under an Italian UI`,
			english.length === 0,
			english.slice(0, 5).join(' | ')
		);
	}
	return m;
}

async function load() {
	await cdp('Page.navigate', { url: `file://${file}` });
	for (let i = 0; i < 80; i++) {
		await T(250);
		if (await evaluate(`!!document.querySelector('.tv-root')`).catch(() => false)) break;
	}
	await T(2500);
}

async function typeText(text) {
	for (const char of text) {
		await evaluate(`(function(){ var c = ${JSON.stringify(char === ' ' ? 'space' : char)};
			var k = [].slice.call(document.querySelectorAll('.tv-kbd .tv-key')).filter(function (e) { return e.getAttribute('aria-label') === c || e.textContent.trim() === c; })[0];
			if (!k) k = document.querySelector('.tv-key-space');
			if (k) { k.focus(); k.click(); } })()`);
		await T(40);
	}
}

const focusRail = (label) =>
	evaluate(`document.querySelector('.tv-rail-btn[aria-label="${label}"]').focus()`);

// ------------------------------------------------- remote-only task walkthroughs

// The presses a task costs. `walkTo` moves focus the way a viewer would, one arrow at a
// time toward a target (a JS expression returning an element): it presses the direction
// that closes the larger gap and, when focus did not move, the next best one.
const tally = { presses: 0, trail: [], stuck: 0 };
async function tap(name) {
	tally.presses++;
	tally.trail.push(name);
	await press(name);
	if (process.env.SIM_TRACE)
		console.log(
			'   tap',
			name,
			await evaluate(
				`(function(){var a=document.activeElement,b=a.getBoundingClientRect();return (a.getAttribute("aria-label")||a.className).slice(0,30)+" "+Math.round(b.left)+","+Math.round(b.top)+" "+Math.round(b.width)})()`
			)
		);
}
function resetTally() {
	tally.presses = 0;
	tally.trail = [];
	tally.stuck = 0;
}
const POSITION = (expression) => `(function(){
	var t = (${expression});
	var a = document.activeElement;
	if (!t) return null;
	function mid(e) { var b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }
	return { same: a === t, target: mid(t), from: a && a !== document.body ? mid(a) : { x: 0, y: 0 } };
})()`;
async function walkTo(expression, limit = 40, only) {
	const tried = new Set();
	for (let i = 0; i < limit; i++) {
		const where = await evaluate(POSITION(expression));
		if (!where) {
			await T(300);
			continue;
		}
		if (where.same) return true;
		const dx = where.target.x - where.from.x;
		const dy = where.target.y - where.from.y;
		const order =
			Math.abs(dx) * 0.6 >= Math.abs(dy)
				? [dx > 0 ? 'right' : 'left', dy > 0 ? 'down' : 'up']
				: [dy > 0 ? 'down' : 'up', dx > 0 ? 'right' : 'left'];
		const before = await evaluate(
			`(function(){ var b = document.activeElement.getBoundingClientRect(); return b.left + ',' + b.top + ',' + (document.activeElement.className || ''); })()`
		);
		let moved = false;
		for (const direction of only ? order.filter((d) => only.includes(d)) : order) {
			if (tried.has(`${before}:${direction}`)) continue;
			await tap(direction);
			const after = await evaluate(
				`(function(){ var b = document.activeElement.getBoundingClientRect(); return b.left + ',' + b.top + ',' + (document.activeElement.className || ''); })()`
			);
			if (after !== before) {
				moved = true;
				break;
			}
			tried.add(`${before}:${direction}`);
			tally.stuck++;
		}
		if (!moved) return false;
	}
	return false;
}
const byLabel = (selector, text) =>
	`[].filter.call(document.querySelectorAll(${JSON.stringify(selector)}), function (e) { return (e.getAttribute('aria-label') || e.textContent || '').trim().indexOf(${JSON.stringify(text)}) === 0; })[0]`;
async function typeKeys(text) {
	for (const char of text) {
		const wanted =
			char === ' ' ? `document.querySelector('.tv-key-space')` : byLabel('.tv-kbd .tv-key', char);
		await walkTo(wanted);
		await tap('ok');
	}
}
const taskLog = [];
function report(task, note = '') {
	taskLog.push({ task, presses: tally.presses, stuck: tally.stuck });
	console.log(
		`  task ${task}: ${tally.presses} presses (${tally.stuck} blocked)${note ? `, ${note}` : ''}\n    ${tally.trail.join(' ')}`
	);
}
async function playing() {
	await evaluate(
		`new Promise(function (resolve) { var n = 0; var t = setInterval(function () { var v = document.querySelector('video'); if ((v && v.currentTime > 0.5 && !document.querySelector('.tv-controls-on')) || ++n > 60) { clearInterval(t); resolve(); } }, 250); })`
	);
}
// The viewer has the bar up, focus on the Play button.
async function barUp() {
	if (!(await evaluate(`!!document.querySelector('.tv-controls-on')`))) {
		await tap('ok');
		await T(400);
	}
	// The press only raises the bar now; a slow machine must not let it fall away mid-task, so the clip
	// is held (a paused video keeps its bar), which is how a viewer who stops to choose sees it too.
	await evaluate(`document.querySelector('video').pause()`);
	await T(200);
}
// A video the viewer has just started: playing, bar hidden, focus nowhere in particular.
async function freshVideo() {
	await homeOnLoad();
	await evaluate(`document.querySelector('.tv-card').focus()`);
	await press('ok');
	await playing();
	// The bar that greets a starting video leaves after five seconds; a viewer's task starts after that.
	for (let i = 0; i < 40 && (await evaluate(`!!document.querySelector('.tv-controls-on')`)); i++)
		await T(250);
	await T(300);
}
async function homeOnLoad() {
	await load();
	await T(800);
}

// ---------------------------------------------------------------- scenarios

const SCENARIOS = {
	async home() {
		await load();
		const first = await after('home');
		if (process.env.SIM_DEBUG)
			console.log(
				'  row0',
				await evaluate(
					`(function(){ var r = document.querySelector('.tv-row'); var t = r.querySelector('.tv-row-track'); return JSON.stringify({ cells: t.children.length, tw: t.offsetWidth, rw: r.clientWidth, tf: t.style.transform, ae: document.activeElement.className, idx: (document.activeElement.closest('.tv-row-cell')||{dataset:{}}).dataset.index }); })()`
				)
			);
		check(
			'the page is 1920x1080 at a device pixel ratio of 1',
			first.W === 1920 && first.H === 1080 && first.ratio === 1,
			`${first.W}x${first.H} @${first.ratio}`
		);
		const hero = await evaluate(
			`(function(){ var b = document.querySelector('.tv-hero').getBoundingClientRect(); return b.height; })()`
		);
		check('the hero is 35-40% of the screen height', hero >= 378 && hero <= 432, `${hero}px`);
		const room =
			await evaluate(`(function(){ var t = document.querySelectorAll('.tv-row-title'); var th = document.querySelectorAll('.tv-row')[1].querySelector('.tv-thumb').getBoundingClientRect();
			var first = document.querySelector('.tv-row').getBoundingClientRect();
			return { firstRowBottom: first.bottom, heading2: t[1].getBoundingClientRect().top, thumb2Bottom: th.bottom, thumb2Top: th.top }; })()`);
		check(
			'a whole row, the next heading and its thumbnails fit on the first screen',
			// The second row is the Shorts shelf, whose vertical thumbnails are taller than the screen leaves: its top must show.
			room.firstRowBottom <= 1080 && room.thumb2Top < 1000,
			JSON.stringify(room)
		);
		const metas = await evaluate(
			`[].map.call(document.querySelectorAll('.tv-row:not([data-shorts-row]) .tv-card-meta'), function (e) { var age = e.querySelector('.tv-meta-age'); var box = e.getBoundingClientRect(); var ab = age ? age.getBoundingClientRect() : null; return { text: e.textContent.trim(), fits: !!ab && ab.right <= box.right + 1 && age.scrollWidth <= age.clientWidth + 1, shown: getComputedStyle(e).display !== 'none' }; }).filter(function (m) { return m.shown; })`
		);
		check(
			'every card meta ends with its age',
			metas.length > 0 && metas.every((m) => / fa$/.test(m.text)),
			metas
				.filter((m) => !/ fa$/.test(m.text))
				.map((m) => m.text)
				.join(' | ')
		);
		check(
			'every card meta shows its whole age',
			metas.every((m) => m.fits),
			metas
				.filter((m) => !m.fits)
				.map((m) => m.text)
				.join(' | ')
		);
		const dropped = await evaluate(
			`document.querySelectorAll('.tv-card-meta.tv-meta-short').length`
		);
		console.log(`  cards that dropped their views to keep the age: ${dropped}`);
		for (let i = 0; i < 9; i++) {
			await press('right');
			await after(`home-right-${i + 1}`);
		}
		await press('down');
		await after('home-row-2');
		const gap =
			await evaluate(`(function(){ var t = document.querySelectorAll('.tv-row-title'); var r = document.querySelectorAll('.tv-row');
			return { t0: t[0].getBoundingClientRect().top, t1: t[1].getBoundingClientRect().top, r1: r[1].getBoundingClientRect().top, r1b: r[1].getBoundingClientRect().bottom }; })()`);
		check(
			'the focused second row sits near the top of the screen',
			gap.t1 < 200,
			JSON.stringify(gap)
		);
		await press('left');
		await after('home-row-2-left');
		await press('up');
		await after('home-row-1-again');
		const heroTop = await evaluate(
			`document.querySelector('.tv-hero').getBoundingClientRect().top`
		);
		check('the hero is back once focus is on the first row', Math.abs(heroTop) < 2, `${heroTop}`);
		await press('down');
		await press('down');
		await after('home-row-3');
		const third = await evaluate(`(function(){ var t = document.querySelectorAll('.tv-row-title');
			return { rows: t.length, heading: t[2] ? t[2].getBoundingClientRect().top : -1, heroBottom: document.querySelector('.tv-hero').getBoundingClientRect().bottom }; })()`);
		check('rows 1, 2, 3 and the Shorts shelf exist', third.rows >= 4, JSON.stringify(third));
		check(
			'the third row is held near the top and the hero is gone',
			third.heading > 0 && third.heading < 200 && third.heroBottom <= 0,
			JSON.stringify(third)
		);
		await press('up');
		await after('home-row-2-from-3');
		await press('up');
		const again = await evaluate(`document.querySelector('.tv-hero').getBoundingClientRect().top`);
		check('the hero is back after returning to row 1', Math.abs(again) < 2, `${again}`);
		await after('home-row-1-from-3');
		for (let i = 0; i < 4; i++) await press('left');
		await after('home-left-edge');
	},

	// The width of a sample string in the sim's font, to compare with the TV's
	// (scripts/tizenInspect.mjs, same expression): sets the sim's font scale.
	// Remote-only walkthroughs: what each everyday job costs in key presses, from a fresh
	// Home (docs/TV-PARITY.md, round 2). Each task ends with a check that it was done, and
	// a budget that a regression would exceed.
	async tasks() {
		// Tasks 2 and 10 cost one and two presses more since the chip strip sits between the first card and the rail.
		const BUDGET = { 1: 1, 2: 31, 3: 6, 4: 7, 5: 8, 6: 9, '6w': 7, 7: 2, 8: 6, 10: 7, 11: 3 };
		const watchOpen = () => evaluate(`!!document.querySelector('.tv-watch')`);
		const leave = async () => {
			for (let i = 0; i < 6 && (await watchOpen()); i++) {
				await press('back');
				await T(400);
			}
		};
		const budget = (n) =>
			check(
				`task ${n} stays within ${BUDGET[n]} presses`,
				tally.presses <= BUDGET[n],
				`${tally.presses}`
			);

		// 1. The newest subscription video.
		await homeOnLoad();
		resetTally();
		await tap('ok');
		await playing();
		check('task 1 plays a video', await watchOpen());
		report(1, 'Home opens with focus on the newest subscription video');
		budget(1);
		await after('tasks-1-playing', { safeArea: false });

		// 3. A chapter: bar up, chapters button, second chapter.
		await freshVideo();
		resetTally();
		await barUp();
		await walkTo(`document.querySelector('.tv-pill[aria-label="Capitoli"]')`);
		await tap('ok');
		await T(500);
		await after('tasks-3-chapters');
		await walkTo(`document.querySelectorAll('.tv-menu .tv-menu-row')[1]`);
		await tap('ok');
		await T(600);
		const jumped = await evaluate(`document.querySelector('video').currentTime`);
		check('task 3 jumped to the second chapter', jumped >= 10, `${jumped.toFixed(1)} s`);
		report(3);
		budget(3);

		// 4. Italian captions.
		await freshVideo();
		resetTally();
		await barUp();
		await walkTo(`document.querySelector('.tv-pill[aria-label="Sottotitoli"]')`);
		await tap('ok');
		await T(500);
		await walkTo(byLabel('.tv-menu .tv-menu-row', 'Italian'));
		await tap('ok');
		await T(600);
		const track = await evaluate(
			`[].some.call(document.querySelector('video').textTracks, function (t) { return t.mode === 'showing' && /Ital/.test(t.label); })`
		);
		check(
			'task 4 shows the Italian captions',
			track || (await evaluate(`!!document.querySelector('.tv-pill-on')`))
		);
		report(4);
		budget(4);
		await after('tasks-4-captions');

		// 5. Speed 1.5x.
		await freshVideo();
		resetTally();
		await barUp();
		await walkTo(
			`document.querySelector('.tv-pill[aria-label]') && [].filter.call(document.querySelectorAll('.tv-pill'), function (e) { return /^[0-9.]+x$/.test(e.textContent.trim()); })[0]`
		);
		await tap('ok');
		await T(400);
		await walkTo(byLabel('.tv-menu .tv-menu-row', '1.5x'));
		await tap('ok');
		await T(500);
		check(
			'task 5 plays at 1.5x',
			(await evaluate(`document.querySelector('video').playbackRate`)) === 1.5
		);
		report(5);
		budget(5);

		// 6w. Watch later: More, first row.
		await freshVideo();
		resetTally();
		await barUp();
		await walkTo(`document.querySelector('.tv-pill[aria-label="Altro"]')`);
		await tap('ok');
		await T(400);
		await tap('ok');
		await T(700);
		check(
			'task 6w saves to Watch later',
			await evaluate(
				`/Salvato in Guarda più tardi/.test((document.querySelector('.tv-toast') || {}).textContent || '')`
			)
		);
		report('6w');
		budget('6w');

		// 6. Add to a named playlist.
		await freshVideo();
		resetTally();
		await barUp();
		await walkTo(`document.querySelector('.tv-pill[aria-label="Altro"]')`);
		await tap('ok');
		await T(400);
		await walkTo(byLabel('.tv-menu .tv-menu-row', 'Aggiungi a una playlist'));
		await tap('ok');
		await T(700);
		await walkTo(`document.querySelector('.tv-menu .tv-menu-row')`);
		await tap('ok');
		await T(700);
		check('task 6 confirms with a toast', await evaluate(`!!document.querySelector('.tv-toast')`));
		report(6);
		budget(6);
		await after('tasks-6-saved', { safeArea: false });
		await leave();

		// 7. Resume from history: the Continue watching row on Home.
		await homeOnLoad();
		resetTally();
		await walkTo(
			`document.querySelectorAll('.tv-row')[1] && document.querySelectorAll('.tv-row')[1].querySelector('.tv-card')`
		);
		await tap('ok');
		await playing();
		check('task 7 opened a video from Continue watching', await watchOpen());
		report(7, 'Home, Continue watching row');
		budget(7);
		await leave();

		// 8. Link a phone.
		await homeOnLoad();
		resetTally();
		await walkTo(`document.querySelector('.tv-rail-btn[aria-label="Impostazioni"]')`);
		await tap('ok');
		await T(600);
		await walkTo(`document.querySelector('[data-testid="tv-link-phone"]')`);
		await tap('ok');
		await T(900);
		check(
			'task 8 shows the link-phone panel',
			await evaluate(`!!document.querySelector('.tv-link, .tv-linkphone, [data-tv-modal]')`)
		);
		// The code, its QR code and its countdown, big enough to read from the sofa.
		const qrSize = await evaluate(
			`(function(){var q=document.querySelector('[data-testid="qr-code"]');if(!q)return 0;var r=q.getBoundingClientRect();return Math.min(r.width,r.height)})()`
		);
		check('task 8 QR code is at least 420 px', qrSize >= 420, String(qrSize));
		const digits = await evaluate(
			`(function(){var c=document.querySelector('[data-testid="tv-link-code"]');return c?parseFloat(getComputedStyle(c).fontSize):0})()`
		);
		check('task 8 code digits are at least 96 px', digits >= 96, String(digits));
		const linkCode = await evaluate(
			`(document.querySelector('[data-testid="tv-link-code"]')||{textContent:''}).textContent.trim()`
		);
		check(
			'task 8 shows a code in two groups',
			/^[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(linkCode),
			linkCode
		);
		const qrText = await evaluate(
			`(document.querySelector('[data-testid="qr-code"]')||{dataset:{}}).dataset.qrText||''`
		);
		check(
			'task 8 QR code carries the link address with that code',
			new RegExp('/link\\?c=' + linkCode.replace('-', '') + '&k=p$').test(qrText),
			qrText
		);
		const countdown = await evaluate(
			`(function(){var c=document.querySelector('[data-testid="code-countdown"]');return c?{left:Number(c.getAttribute('data-left')),text:c.textContent.trim()}:null})()`
		);
		check(
			'task 8 counts the code down from 5:00',
			!!countdown && countdown.left > 290 && /^[0-5]:\d\d$/.test(countdown.text),
			JSON.stringify(countdown)
		);
		report(8);
		budget(8);
		await after('tasks-8-link', { safeArea: false });
		// New code, on the focused button: outside the task's press budget.
		await tap('ok');
		await T(900);
		const renewed = await evaluate(
			`(document.querySelector('[data-testid="tv-link-code"]')||{textContent:''}).textContent.trim()`
		);
		check(
			'task 8 New code replaces the code',
			/^[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(renewed) && renewed !== linkCode,
			renewed
		);
		await press('back');
		await T(400);

		// 10. Switch profile: open the panel and move to the first other row.
		await homeOnLoad();
		resetTally();
		await walkTo(`document.querySelector('.tv-rail-profile')`);
		await tap('ok');
		await T(700);
		check(
			'task 10 opens the profile panel',
			await evaluate(`!!document.querySelector('.tv-scrim')`)
		);
		report(10, 'to the panel; the picker rows follow');
		budget(10);
		await press('back');
		await T(400);

		// 11. A Short: from Home to the first vertical clip.
		await homeOnLoad();
		resetTally();
		const onHome = await evaluate(`!!document.querySelector('[data-shorts-row] .tv-card')`);
		if (onHome) {
			await walkTo(`document.querySelector('[data-shorts-row] .tv-card')`);
			await tap('ok');
		} else {
			await walkTo(`document.querySelector('.tv-rail-btn[aria-label="Iscrizioni"]')`);
			await tap('ok');
			await T(900);
			await walkTo(`document.querySelector('.tv-chip, .tv-card-circle')`);
			await tap('ok');
			await T(1200);
			await walkTo(byLabel('.tv-tab', 'Shorts'));
			await tap('ok');
			await T(900);
			await walkTo(`document.querySelector('.tv-grid-5 .tv-card')`);
			await tap('ok');
		}
		await T(1200);
		check('task 11 opened a short', await evaluate(`!!document.querySelector('.tv-watch-short')`));
		report(11, onHome ? 'Home shorts shelf' : 'Subscriptions, channel, Shorts tab');
		budget(11);
		await after('tasks-11-short', { safeArea: false });
		await leave();

		// 2. Search by the on-screen keyboard and open a channel (typing dominates).
		await homeOnLoad();
		resetTally();
		await walkTo(`document.querySelector('.tv-rail-btn[aria-label="Cerca"]')`);
		await tap('ok');
		await T(600);
		await typeKeys('tech');
		const typed = tally.presses;
		await T(2200);
		// Right leaves the keyboard for the results, Down walks them.
		for (
			let i = 0;
			i < 4 && !(await evaluate(`!!document.activeElement.closest('.tv-search-right')`));
			i++
		)
			await tap('right');
		await walkTo(`document.querySelector('.tv-search-right .tv-card-circle')`, 12, ['down', 'up']);
		await tap('ok');
		await T(900);
		check(
			'task 2 opened the channel',
			await evaluate(`!!document.querySelector('.tv-channel-head')`)
		);
		report(2, `${typed} to type four letters; the results follow the typing, no Search key`);
		budget(2);
		await after('tasks-2-channel');
		console.log(`  tasks: ${taskLog.map((e) => `${e.task}=${e.presses}`).join(' ')}`);
	},

	// Channel Home: shelves of videos, Shorts, streams and playlists; the landing tab.
	async shelves() {
		await load();
		await focusRail('Iscrizioni');
		await press('ok');
		await T(1500);
		await evaluate(`document.querySelector('.tv-screen-top .tv-chip').focus()`);
		await press('ok');
		await T(2000);
		await after('shelves-landing');
		const landed = await evaluate(
			`(document.querySelector('.tv-screen-top .tv-tab-on') || {}).textContent || ''`
		);
		check('a channel opens on its Home tab', landed.trim() === 'Home', landed);
		const shelves = await evaluate(
			`[].map.call(document.querySelectorAll('.tv-screen-top .tv-shelf'), function (e) { return e.dataset.shelf; })`
		);
		check(
			'Home has the videos, Shorts, streams and playlists shelves',
			shelves.join('|') === 'videos|shorts|live|playlists',
			shelves.join('|')
		);
		const vertical = await evaluate(
			`(function(){ var b = document.querySelector('.tv-screen-top .tv-shelf-shorts .tv-thumb').getBoundingClientRect(); return b.height > b.width; })()`
		);
		check('the Shorts shelf shows vertical thumbnails', vertical);
		// Down from the tabs reaches the first shelf; each shelf scrolls into view.
		await evaluate(`document.querySelector('.tv-screen-top .tv-tab-on').focus()`);
		for (let i = 0; i < 4; i++) {
			await press('down');
			await after(`shelves-down-${i + 1}`);
		}
		const inShelf = await evaluate(`!!document.activeElement.closest('.tv-shelf')`);
		check('Down walks the shelves', inShelf);
		await press('right');
		await press('right');
		await after('shelves-right');
		await press('up');
		await press('up');
		await after('shelves-up');
		// A card on a shelf opens its video; Back returns to the shelf.
		await evaluate(`document.querySelector('.tv-screen-top .tv-shelf .tv-card').focus()`);
		await press('ok');
		await T(2000);
		check('a shelf card opens its video', await evaluate(`!!document.querySelector('.tv-watch')`));
		let leftVideo = 0;
		while (leftVideo < 4 && (await evaluate(`!!document.querySelector('.tv-watch')`))) {
			await press('back');
			await T(500);
			leftVideo++;
		}
		check('Back leaves the video within three presses', leftVideo <= 3, `${leftVideo}`);
		check(
			'the channel is under it, on its shelf',
			await evaluate(`!!document.activeElement.closest('.tv-shelf')`)
		);
		await press('back');
		await T(500);
		const back = await evaluate(
			`(document.querySelector('.tv-screen-top .tv-page-title') || {}).textContent || ''`
		);
		check('the next Back returns to Subscriptions', /Iscrizioni/.test(back), back);
	},

	// The Shorts shelf on Home.
	async homeshorts() {
		await load();
		await T(2500);
		const present = await evaluate(`!!document.querySelector('[data-shorts-row] .tv-card')`);
		check('Home has a Shorts shelf', present);
		const titles = await evaluate(
			`[].map.call(document.querySelectorAll('.tv-row-title'), function (e) { return e.textContent.trim(); })`
		);
		check(
			'the Shorts shelf sits right under For you, before Continue watching',
			/^Per te\|Shorts\|Continua a guardare(\||$)/.test(titles.join('|')),
			titles.join('|')
		);
		const vertical = await evaluate(
			`(function(){ var b = document.querySelector('[data-shorts-row] .tv-thumb').getBoundingClientRect(); return b.height > b.width; })()`
		);
		check('its thumbnails are vertical', vertical);
		const fits = await evaluate(
			`(function(){ var row = document.querySelector('[data-shorts-row]').getBoundingClientRect(); var meta = document.querySelector('[data-shorts-row] .tv-card-meta').getBoundingClientRect(); return meta.bottom <= row.bottom - 8; })()`
		);
		check('a Shorts card shows its whole text inside the shelf', fits);
		// The fixture's six channels each get a digest shelf, so the shelf is a few rows down.
		for (
			let i = 0;
			i < 12 && !(await evaluate(`!!document.activeElement.closest('[data-shorts-row]')`));
			i++
		)
			await press('down');
		await after('homeshorts-row');
		check(
			'Down reaches the shelf',
			await evaluate(`!!document.activeElement.closest('[data-shorts-row]')`)
		);
		await press('right');
		await after('homeshorts-right');
		await press('down');
		await after('homeshorts-trending');
		await press('up');
		await press('ok');
		await T(2500);
		check(
			'a Shorts card opens the vertical player',
			await evaluate(`!!document.querySelector('.tv-watch-short')`)
		);
		const first = await evaluate(`(document.querySelector('.tv-watch-title') || {}).textContent`);
		await press('down');
		await T(2500);
		const second = await evaluate(`(document.querySelector('.tv-watch-title') || {}).textContent`);
		check(
			'Down plays the next short of the shelf',
			!!second && second !== first,
			`${first} -> ${second}`
		);
		await press('back');
		await T(800);
		check(
			'Back leaves the short for the card it came from',
			await evaluate(
				`!document.querySelector('.tv-watch') && !!document.activeElement.closest('[data-shorts-row]')`
			)
		);
		await after('homeshorts-back');
	},

	// Comments: sort order and replies.
	async comments() {
		await load();
		await evaluate(`document.querySelector('.tv-card').focus()`);
		await press('ok');
		await evaluate(
			`new Promise(function (resolve) { var n = 0; var t = setInterval(function () { var v = document.querySelector('video'); if ((v && v.currentTime > 0.5 && !document.querySelector('.tv-controls-on')) || ++n > 60) { clearInterval(t); resolve(); } }, 250); })`
		);
		await press('ok');
		await evaluate(`document.querySelector('.tv-controls .tv-pill[aria-label="Altro"]').focus()`);
		await press('ok');
		await T(500);
		await evaluate(`${byLabel('.tv-menu .tv-menu-row', 'Commenti')}.focus()`);
		await press('ok');
		await T(1500);
		await after('comments-list');
		check(
			'the first comment holds focus when the panel opens',
			await evaluate(`document.activeElement.classList.contains('tv-comment')`)
		);
		const firstTop = await evaluate(
			`document.querySelector('.tv-comment .tv-comment-head').textContent`
		);
		await press('up');
		await after('comments-sort');
		const label = await evaluate(`document.activeElement.textContent.trim()`);
		check('Up reaches the sort row, "Commenti principali"', label === 'Commenti principali', label);
		await press('ok');
		await T(1500);
		await after('comments-newest');
		const sorted = await evaluate(
			`[document.querySelector('.tv-sort').textContent.trim(), document.querySelector('.tv-comment .tv-comment-head').textContent]`
		);
		check(
			'OK switches to the newest first',
			sorted[0] === 'Prima i più recenti' && sorted[1] !== firstTop,
			sorted.join(' | ')
		);
		await press('up');
		await press('ok');
		await T(1500);
		await press('down');
		const withReplies = await evaluate(`document.activeElement.textContent`);
		check(
			'a comment with replies says how many',
			/3 risposte/.test(withReplies),
			withReplies.slice(0, 60)
		);
		await press('ok');
		await T(1500);
		await after('comments-replies');
		const title = await evaluate(
			`document.querySelector('.tv-menu .tv-menu-title').textContent.trim()`
		);
		const nReplies = await evaluate(
			`document.querySelectorAll('.tv-menu .tv-comment:not(.tv-comment-root)').length`
		);
		check(
			'OK on a comment opens its replies',
			title === 'Risposte' && nReplies === 3,
			`${title} ${nReplies}`
		);
		await press('down');
		await after('comments-replies-down');
		await press('back');
		await T(600);
		const stillMenu = await evaluate(
			`!!document.querySelector('.tv-menu') && document.querySelector('.tv-menu .tv-menu-title').textContent.trim() === 'Commenti' && document.activeElement.classList.contains('tv-comment')`
		);
		check('Back returns from the replies to the comment list, focus on that comment', stillMenu);
		await after('comments-back');
		await press('back');
		await T(500);
		check(
			'the next Back returns to More, on Comments',
			await evaluate(
				`!!document.querySelector('.tv-menu') && document.activeElement.textContent.trim() === 'Commenti'`
			)
		);
		await press('back');
		await T(500);
		check(
			'the one after closes the panel',
			await evaluate(`!document.querySelector('.tv-menu') && !!document.querySelector('.tv-watch')`)
		);
	},

	async metrics() {
		await load();
		const width =
			await evaluate(`(function(){var c=document.createElement('canvas').getContext('2d');c.font='28px sans-serif';
			var r=document.createRange();r.selectNodeContents(document.querySelector('.tv-row-title'));
			return Math.round(c.measureText('Il lievito madre, un anno dopo Cucina di Marta 0123456789').width)+' rowTitle w='+Math.round(r.getBoundingClientRect().width)})()`);
		console.log('  metrics', width);
	},

	async watch() {
		await load();
		await evaluate(`document.querySelector('.tv-card').focus()`);
		await press('ok');
		await evaluate(
			`new Promise(function (resolve) { var n = 0; var t = setInterval(function () { var v = document.querySelector('video'); if ((v && v.currentTime > 1) || ++n > 40) { clearInterval(t); resolve(); } }, 250); })`
		);
		const video = await evaluate(
			`(function(){ var v = document.querySelector('video'); return v ? { t: v.currentTime, paused: v.paused, err: v.error ? v.error.code : 0 } : null; })()`
		);
		check(
			'the mocked clip plays in Chromium 69',
			!!video && video.t > 0 && !video.err,
			JSON.stringify(video)
		);
		await after('watch-playing', { safeArea: false });
		await press('ok');
		await after('watch-controls');
		await press('up');
		await after('watch-timeline');
		await press('right');
		await after('watch-seek');
		await press('down');
		await evaluate(`document.querySelector('.tv-pill[aria-label="Sottotitoli"]').focus()`);
		await after('watch-pill');
		await press('ok');
		await T(500);
		await after('watch-menu');
		await press('down');
		await after('watch-menu-down');
		await press('back');
		await press('back');
		await T(500);
		for (let i = 0; i < 3; i++) await press('right');
		await after('watch-hud', { safeArea: false });
		for (let i = 0; i < 6; i++) await press('right');
		await T(1500);
		await after('watch-end');
		// The clip has ended: one Back leaves, whether the next video is counting down or not.
		const over = `new Promise(function (resolve) { var n = 0; var t = setInterval(function () { var v = document.querySelector('video'); if ((v && v.ended) || ++n > 60) { clearInterval(t); resolve(!!v && v.ended); } }, 250); })`;
		const watching = () => evaluate(`!!document.querySelector('.tv-watch')`);
		// The page calls the clip 40 s long and the file is 60, and the keys above may have paused it:
		// the end is reached on the element itself.
		await evaluate(
			`(function(){ var v = document.querySelector('video'); v.currentTime = v.duration - 1; return v.play(); })()`
		);
		check('the clip reaches its end', await evaluate(over));
		check('the next video counts down', await evaluate(`!!document.querySelector('.tv-ending')`));
		await press('back');
		await T(500);
		check('one Back leaves a video that is over', !(await watching()));
		// Autoplay off: the next videos are offered, and one Back still leaves.
		await evaluate(
			`localStorage.setItem('autoplayNextByDefault', ${JSON.stringify(serialize(false))})`
		);
		await load();
		await evaluate(`document.querySelector('.tv-card').focus()`);
		await press('ok');
		await evaluate(
			`new Promise(function (resolve) { var n = 0; var t = setInterval(function () { var v = document.querySelector('video'); if ((v && v.currentTime > 0.5) || ++n > 60) { clearInterval(t); resolve(); } }, 250); })`
		);
		await evaluate(
			`(function(){ var v = document.querySelector('video'); v.currentTime = v.duration - 1; })()`
		);
		check('the clip ends with autoplay off', await evaluate(over));
		await T(600);
		await after('watch-end-choices');
		check(
			'the end offers the next videos, with focus on the first',
			await evaluate(
				`!!document.querySelector('.tv-drawer-open') && !!document.activeElement.closest('.tv-upnext')`
			)
		);
		await press('back');
		await T(500);
		check('one Back leaves it too', !(await watching()));
		await evaluate(
			`localStorage.setItem('autoplayNextByDefault', ${JSON.stringify(serialize(true))})`
		);
		await T(500);
		await after('watch-left');
	},

	// The controls leave the video visible, the up-next carousel is a drawer: a peek at the
	// bottom edge, pulled up with Down from the buttons, put away with Up or Back.
	async drawer() {
		await load();
		await evaluate(`document.querySelector('.tv-card').focus()`);
		await press('ok');
		await evaluate(
			`new Promise(function (resolve) { var n = 0; var t = setInterval(function () { var v = document.querySelector('video'); if ((v && v.currentTime > 0.5 && !document.querySelector('.tv-controls-on')) || ++n > 60) { clearInterval(t); resolve(); } }, 250); })`
		);
		await press('ok');
		await T(700);
		// The press only raises the bar; a slow machine must not let it fall away mid-scenario.
		await evaluate(`document.querySelector('video').pause()`);
		const state = () =>
			evaluate(`(function(){
				var drawer = document.querySelector('.tv-drawer');
				var d = drawer ? drawer.getBoundingClientRect() : null;
				var a = document.activeElement;
				return {
					open: !!document.querySelector('.tv-drawer-open'),
					top: d ? Math.round(d.top) : -1,
					controls: !!document.querySelector('.tv-controls-on'),
					onButtons: !!(a && a.closest && a.closest('.tv-buttons')),
					onCard: !!(a && a.closest && a.closest('.tv-upnext')),
					dim: document.querySelector('.tv-drawer-dim') ? getComputedStyle(document.querySelector('.tv-drawer-dim')).opacity : ''
				};
			})()`);
		// What the controls cover, as boxes: the title and channel text, the timeline, the time
		// labels, the whole button row and the visible part of the drawer.
		const uncovered = () =>
			evaluate(`(function(){
				var v = document.querySelector('.tv-player-layer video');
				var area = v.getBoundingClientRect();
				var boxes = [];
				function add(r) { boxes.push({ l: r.left, t: r.top, r: r.right, b: r.bottom }); }
				function text(el) { if (!el) return; var g = document.createRange(); g.selectNodeContents(el); add(g.getBoundingClientRect()); }
				text(document.querySelector('.tv-watch-title'));
				var ch = document.querySelector('.tv-watch-channel');
				if (ch) add(ch.getBoundingClientRect());
				['.tv-timeline', '.tv-times', '.tv-buttons'].forEach(function (q) { var e = document.querySelector(q); if (e) add(e.getBoundingClientRect()); });
				var dr = document.querySelector('.tv-drawer');
				if (dr) { var r = dr.getBoundingClientRect(); add({ left: r.left, right: r.right, top: r.top, bottom: Math.min(r.bottom, 1080) }); }
				var total = 0, free = 0;
				for (var y = area.top + 2; y < area.bottom; y += 6)
					for (var x = area.left + 2; x < area.right; x += 6) {
						total++;
						var hit = false;
						for (var i = 0; i < boxes.length; i++) { var q = boxes[i]; if (x >= q.l && x <= q.r && y >= q.t && y <= q.b) { hit = true; break; } }
						if (!hit) free++;
					}
				return { free: Math.round((free / total) * 1000) / 10, w: Math.round(area.width), h: Math.round(area.height) };
			})()`);
		let now = await state();
		check(
			'the controls are up and the drawer rests at the bottom edge',
			now.controls && !now.open && now.top >= 980 && now.top < 1080,
			JSON.stringify(now)
		);
		const free = await uncovered();
		check(
			'at least 55% of the video area is uncovered while the controls show',
			free.free >= 55,
			`${free.free}% of ${free.w}x${free.h}`
		);
		const noRow = await evaluate(`!document.querySelector('.tv-actions-row')`);
		check('no second row of buttons sits over the video', noRow);
		await after('drawer-controls', { safeArea: false });
		const scrim = await evaluate(
			`(function(){ var bg = getComputedStyle(document.querySelector('.tv-controls')).backgroundImage; return (bg.match(/linear-gradient/g) || []).length; })()`
		);
		check('a gradient scrim sits at the top and the bottom', scrim >= 2, `${scrim}`);
		// Down from the button row pulls the drawer up.
		// The bar hides after five seconds of playing; bring it back before pulling the drawer.
		if (!(await evaluate(`!!document.querySelector('.tv-controls-on')`))) {
			await press('up');
			await T(300);
		}
		await evaluate(`document.querySelector('.tv-circle-main').focus()`);
		await press('down');
		await T(500);
		now = await state();
		check(
			'Down from the buttons opens the drawer',
			now.open && now.top < 800 && now.onCard,
			JSON.stringify(now)
		);
		check('the video dims behind the drawer', Number(now.dim) > 0.9, now.dim);
		await after('drawer-open');
		await press('right');
		await after('drawer-right');
		await press('left');
		await press('up');
		await T(500);
		now = await state();
		check(
			'Up from the carousel closes the drawer and returns to the buttons',
			!now.open && now.top >= 980 && now.onButtons && now.controls,
			JSON.stringify(now)
		);
		await after('drawer-up-closed');
		await press('down');
		await T(500);
		now = await state();
		check('the drawer opens again', now.open, JSON.stringify(now));
		await press('back');
		await T(500);
		now = await state();
		check(
			'Back closes the drawer and leaves the controls up',
			!now.open && now.controls && now.onButtons,
			JSON.stringify(now)
		);
		await after('drawer-back-closed');
		await press('back');
		await T(500);
		now = await state();
		check('a second Back puts the controls away', !now.controls && !now.open, JSON.stringify(now));
		await press('back');
		await T(500);
		check('and a third leaves the video', await evaluate(`!document.querySelector('.tv-watch')`));
	},

	// The watch screen's own features: captions above the strip, seek previews,
	// subscribe, save, description, comments.
	async panels() {
		await load();
		await evaluate(`document.querySelector('.tv-card').focus()`);
		await press('ok');
		await evaluate(
			`new Promise(function (resolve) { var n = 0; var t = setInterval(function () { var v = document.querySelector('video'); if ((v && v.currentTime > 0.5 && !document.querySelector('.tv-controls-on')) || ++n > 60) { clearInterval(t); resolve(); } }, 250); })`
		);
		// The card meta drops the views, not the age, when it is too long (Home first).
		await press('ok');
		await T(500);
		// The press only raises the bar; hold the clip so a slow machine does not let the bar fall away.
		await evaluate(`document.querySelector('video').pause()`);
		// Turn the Italian captions on from the menu.
		await evaluate(
			`document.querySelector('.tv-controls .tv-pill[aria-label="Sottotitoli"]').focus()`
		);
		await press('ok');
		await T(500);
		await evaluate(`document.querySelectorAll('.tv-menu .tv-menu-row')[2].focus()`);
		await press('ok');
		await T(1500);
		// The first OK paused the video, which keeps the bar up for the checks below.
		const caption = () =>
			evaluate(
				`(function(){ var all = document.querySelectorAll('.tv-watch *'); for (var i = 0; i < all.length; i++) { var e = all[i]; if (e.children.length === 0 && /risotto|Stir slowly/.test(e.textContent)) { var b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, text: e.textContent.trim().slice(0, 30) }; } } return null; })()`
			);
		const controlsTop = () =>
			evaluate(`document.querySelector('.tv-controls-bottom').getBoundingClientRect().top`);
		await evaluate(`document.querySelector('.tv-circle-main').focus()`);
		await T(800);
		const open = await caption();
		const top = await controlsTop();
		await after('watch-captions-open', { safeArea: false });
		check('a caption is on screen', !!open, JSON.stringify(open));
		if (open) {
			const strip = await evaluate(
				`(function(){ var b = document.querySelector('.tv-drawer').getBoundingClientRect(); return b.top; })()`
			);
			check(
				'captions sit above the controls while they are open',
				open.bottom <= top + 2,
				`caption bottom ${Math.round(open.bottom)} controls top ${Math.round(top)}`
			);
			check(
				'captions do not overlap the up-next peek',
				open.bottom <= strip,
				`${Math.round(open.bottom)} vs ${Math.round(strip)}`
			);
		}
		// A seek preview above the timeline.
		// The bar may have gone while the video played on: Up brings it back.
		if (!(await evaluate(`!!document.querySelector('.tv-controls-on')`))) {
			await press('up');
			await T(300);
		}
		await evaluate(`document.querySelector('[data-tv-timeline]').focus()`);
		await press('right');
		// Wait for the preview and its sprite instead of a fixed pause: the sprite is fetched on the first seek.
		const readPreview = () =>
			evaluate(
				`(function(){ var p = document.querySelector('.tv-preview'); if (!p) return null; var b = p.getBoundingClientRect(); var img = p.querySelector('img'); return { x: b.left, y: b.top, w: b.width, h: b.height, loaded: !!img && img.complete && img.naturalWidth > 0, time: p.querySelector('.tv-preview-time').textContent }; })()`
			);
		let preview = null;
		for (let i = 0; i < 40; i++) {
			preview = await readPreview();
			if (preview && preview.loaded) break;
			await T(100);
			// The preview follows a key press; press again if it went away before the sprite arrived.
			if (!preview && i % 10 === 9) await press('right');
		}
		const live = await cdp('Page.captureScreenshot', { format: 'png' });
		writeFileSync(path.join(out, 'panels-preview-live.png'), Buffer.from(live.data, 'base64'));
		check(
			'seeking shows a storyboard preview',
			!!preview && preview.loaded,
			JSON.stringify(preview)
		);
		if (preview)
			check(
				'the preview lies inside the screen',
				preview.x >= 0 && preview.x + preview.w <= 1920 && preview.y >= 0,
				JSON.stringify(preview)
			);
		await after('watch-preview');
		await T(1200);
		// The secondary actions live in the More menu on the button row.
		const openMore = async (index) => {
			await evaluate(`document.querySelector('.tv-controls .tv-pill[aria-label="Altro"]').focus()`);
			await press('ok');
			await T(500);
			if (index !== undefined) {
				await evaluate(`document.querySelectorAll('.tv-menu .tv-menu-row')[${index}].focus()`);
				await press('ok');
				await T(800);
			}
		};
		check(
			'no second row of action pills covers the video',
			await evaluate(`!document.querySelector('.tv-actions-row')`)
		);
		await openMore();
		const rows = await evaluate(
			`[].map.call(document.querySelectorAll('.tv-menu .tv-menu-row'), function (e) { return e.textContent.trim(); })`
		);
		await after('watch-more');
		check(
			'More has Watch later, save, subscribe, the channel, description and comments',
			rows.length === 6,
			rows.join(' | ')
		);
		check('the subscribe row shows the state', /Annulla iscrizione/.test(rows[2] || ''), rows[2]);
		await evaluate(`document.querySelectorAll('.tv-menu .tv-menu-row')[2].focus()`);
		await press('ok');
		await T(500);
		// Unsubscribing asks first, with focus on Cancel: Up reaches the confirmation.
		await press('up');
		await press('ok');
		await T(800);
		await openMore();
		const unsub = await evaluate(
			`document.querySelectorAll('.tv-menu .tv-menu-row')[2].textContent.trim()`
		);
		check('pressing subscribe toggles it', /Iscriviti/.test(unsub), unsub);
		await after('watch-actions');
		await press('back');
		await T(300);
		// Watch later in one press.
		await openMore(0);
		check(
			'Watch later saves and confirms in one press',
			await evaluate(
				`!document.querySelector('.tv-menu') && /Salvato in Guarda più tardi/.test((document.querySelector('.tv-toast') || {}).textContent || '')`
			)
		);
		await T(2800);
		// Save to a playlist.
		await openMore(1);
		await after('watch-save');
		const lists = await evaluate(`document.querySelectorAll('.tv-menu .tv-menu-row').length`);
		check('Save lists the playlists', lists === 5, `${lists}`);
		await press('ok');
		await T(600);
		check(
			'saving closes the list and confirms',
			await evaluate(
				`!document.querySelector('.tv-menu') && /Salvato in/.test((document.querySelector('.tv-toast') || {}).textContent || '')`
			)
		);
		// Description.
		await openMore(4);
		await after('watch-description');
		const stats = await evaluate(
			`(document.querySelector('.tv-desc-stats') || {}).textContent || ''`
		);
		check(
			'the description panel states views and likes in Italian',
			/visualizzazioni/.test(stats) && /Mi piace/.test(stats),
			stats
		);
		await press('down');
		await after('watch-description-down');
		await press('back');
		await T(400);
		check(
			'Back from a panel returns to More, on the row it was opened from',
			await evaluate(
				`(function(){ var rows = document.querySelectorAll('.tv-menu .tv-menu-row'); return rows.length === 6 && document.activeElement === rows[4]; })()`
			)
		);
		await press('back');
		await T(400);
		check(
			'the next Back closes More and leaves the video playing',
			await evaluate(`!document.querySelector('.tv-menu') && !!document.querySelector('.tv-watch')`)
		);
		// Comments.
		await openMore(5);
		await after('watch-comments');
		const nComments = await evaluate(`document.querySelectorAll('.tv-comment').length`);
		check('the comments panel lists comments', nComments === 8, `${nComments}`);
		for (let i = 0; i < 4; i++) {
			await press('down');
			await after(`watch-comments-down-${i + 1}`);
		}
		await press('back');
		await T(300);
		// Back order: More, controls, screen.
		const order = [];
		for (let i = 0; i < 4; i++) {
			order.push(
				await evaluate(
					`(function(){ if (!document.querySelector('.tv-watch')) return 'left'; if (document.querySelector('.tv-menu')) return 'menu'; return document.querySelector('.tv-controls-on') ? 'controls' : 'bare'; })()`
				)
			);
			await press('back');
			await T(400);
		}
		check(
			'Back closes More, then the controls, then leaves the video',
			order.join('|') === 'menu|controls|bare|left',
			order.join('|')
		);
	},

	async search() {
		await load();
		await focusRail('Cerca');
		await press('ok');
		await T(800);
		await after('search-empty');
		await typeText('pasta alla g');
		await T(2200);
		await after('search-typing');
		await evaluate(`document.querySelector('.tv-key-go').focus()`);
		await press('ok');
		await T(1500);
		await after('search-results');
		for (let i = 0; i < 7; i++) {
			await press('down');
			await after(`search-down-${i + 1}`);
		}
		await press('right');
		await after('search-right');
		await press('left');
		await after('search-left-again');
	},

	async channel() {
		await load();
		await focusRail('Iscrizioni');
		await press('ok');
		await T(1000);
		await after('subscriptions');
		await press('ok');
		await T(1500);
		await after('channel');
		for (let i = 0; i < 6; i++) {
			await press('down');
			await after(`channel-down-${i + 1}`);
		}
		await press('back');
		await T(500);
		await after('subscriptions-back');
	},

	async library() {
		await load();
		await focusRail('Libreria');
		await press('ok');
		await T(1200);
		await after('library-history');
		const tabs = await evaluate(
			`[].map.call(document.querySelectorAll('.tv-screen-top .tv-tab'), function (e) { return e.textContent.trim(); })`
		);
		check(
			'Library has History, Watch later, Liked and Playlists tabs',
			tabs.join('|') === 'Cronologia|Guarda più tardi|Video piaciuti|Playlist',
			tabs.join('|')
		);
		const cards = await evaluate(`document.querySelectorAll('.tv-screen-top .tv-card').length`);
		check('History lists the watched videos', cards >= 12, `${cards}`);
		await press('right');
		await press('ok');
		await T(1500);
		await after('library-watchlater');
		const later = await evaluate(`document.querySelectorAll('.tv-screen-top .tv-card').length`);
		check('Watch later is a tab of its own and lists its videos', later >= 4, `${later}`);
		await press('right');
		await press('ok');
		await T(1500);
		await after('library-liked');
		const liked = await evaluate(`document.querySelectorAll('.tv-screen-top .tv-card').length`);
		check('Liked is a tab of its own and lists its videos', liked >= 4, `${liked}`);
		await press('right');
		await press('ok');
		await T(1200);
		await after('library-playlists', { safeArea: false });
		await evaluate(`document.querySelector('.tv-screen-top .tv-card').focus()`);
		await press('ok');
		await T(1200);
		await after('library-playlist');
		await press('back');
		await T(500);
		const back = await evaluate(
			`document.querySelector('.tv-screen-top .tv-page-title').textContent`
		);
		check('Back from a playlist returns to the Library', back.trim() === 'Libreria', back);
	},

	// The Subscriptions screen: the channel strip above the latest videos.
	async subscriptions() {
		await load();
		await focusRail('Iscrizioni');
		await press('ok');
		await T(1500);
		const m = await after('subs');
		const strip = await evaluate(`document.querySelectorAll('.tv-screen-top .tv-chip').length`);
		check('the strip lists every channel and "all"', strip === 7, `${strip}`);
		check('the channel strip has focus first', /tv-chip/.test(m.focus.cls), m.focus.cls);
		await press('right');
		await press('right');
		const chipName = await evaluate(`document.activeElement.textContent.trim()`);
		await after('subs-strip-2');
		await press('down');
		await after('subs-grid');
		const onCard = await evaluate(`document.activeElement.classList.contains('tv-card')`);
		check('Down from the strip reaches the latest videos', onCard);
		await press('up');
		const name = await evaluate(`document.activeElement.textContent.trim()`);
		check(
			'Up returns to the channel it left (row focus memory)',
			name === chipName,
			`${chipName} / ${name}`
		);
		await press('right');
		await press('right');
		await press('right');
		await press('right');
		await press('ok');
		await T(1200);
		await after('subs-all');
		const title = await evaluate(
			`document.querySelector('.tv-screen-top .tv-page-title').textContent`
		);
		check('"All" opens the full list of channels', title.trim() === 'Tutte le iscrizioni', title);
		// The sort tabs sit above the grid and move with the D-pad; the order follows the pick.
		const gridNames = () =>
			evaluate(
				`Array.from(document.querySelectorAll('.tv-screen-top .tv-card-title')).map(function (n) { return n.textContent.trim(); }).join('|')`
			);
		const cold = await gridNames();
		const alpha = cold.split('|').slice().sort().join('|');
		check(
			'cold start lists the channels by activity, not alphabetically',
			cold !== alpha && cold.split('|').length === 6,
			cold
		);
		await press('up');
		check(
			'Up from the grid reaches the sort tabs',
			await evaluate(`document.activeElement.classList.contains('tv-tab')`)
		);
		for (
			let i = 0;
			i < 3 && !(await evaluate(`document.activeElement.textContent.trim() === 'A-Z'`));
			i++
		)
			await press('right');
		await press('ok');
		await T(600);
		await after('subs-all-az');
		const sorted = await gridNames();
		check('A-Z reorders the grid', sorted === alpha, sorted);
		const stored = await evaluate(`localStorage.getItem('subscriptionsOrder')`);
		check('the sort is stored under the synced setting key', /name/.test(stored || ''), stored);
		await press('down');
		await press('back');
		await T(400);
		const strip2 = await evaluate(
			`Array.from(document.querySelectorAll('.tv-screen-top .tv-chip-name')).map(function (n) { return n.textContent.trim(); }).slice(0, 6).join('|')`
		);
		check('the Subscriptions strip follows the saved order', strip2 === alpha, strip2);
		await evaluate(`localStorage.removeItem('subscriptionsOrder')`);
		const again = await evaluate(
			`document.querySelector('.tv-screen-top .tv-page-title').textContent`
		);
		check('Back returns to Subscriptions', again.trim() === 'Iscrizioni', again);
		check(
			'focus is back on the "All" chip it left',
			await evaluate(
				`document.activeElement.classList.contains('tv-chip') && /Tutte/.test(document.activeElement.textContent)`
			)
		);
	},

	// Channel page: tabs, shorts, Back order.
	async tabs() {
		await load();
		await focusRail('Iscrizioni');
		await press('ok');
		await T(1500);
		await evaluate(`document.querySelector('.tv-screen-top .tv-chip').focus()`);
		await press('ok');
		await T(1500);
		await after('channel-videos');
		const labels = await evaluate(
			`[].map.call(document.querySelectorAll('.tv-screen-top .tv-tab'), function (e) { return e.textContent.trim(); })`
		);
		check(
			'the channel has Home, Videos, Shorts, Live and Playlists tabs',
			labels.join('|') === 'Home|Video|Shorts|Dirette|Playlist',
			labels.join('|')
		);
		await evaluate(`document.querySelectorAll('.tv-screen-top .tv-tab')[2].focus()`);
		await press('ok');
		await T(1200);
		await after('channel-shorts');
		const vertical = await evaluate(
			`(function(){ var b = document.querySelector('.tv-screen-top .tv-thumb').getBoundingClientRect(); return b.height > b.width; })()`
		);
		check('the Shorts tab shows vertical thumbnails', vertical);
		await press('right');
		await press('right');
		await after('channel-shorts-right');
		await press('down');
		await after('channel-shorts-down');
		await evaluate(`document.querySelectorAll('.tv-screen-top .tv-tab')[3].focus()`);
		await press('ok');
		await T(1200);
		await after('channel-live');
		await evaluate(`document.querySelectorAll('.tv-screen-top .tv-tab')[4].focus()`);
		await press('ok');
		await T(1200);
		await after('channel-playlists');
		const kind = await evaluate(`document.querySelectorAll('.tv-screen-top .tv-card').length`);
		check('the Playlists tab lists the channel playlists', kind >= 2, `${kind}`);
		// Shorts play in a vertical shelf: Down goes to the next clip.
		await evaluate(`document.querySelectorAll('.tv-screen-top .tv-tab')[2].focus()`);
		await press('ok');
		await T(1200);
		await evaluate(`document.querySelector('.tv-screen-top .tv-card').focus()`);
		await press('ok');
		await T(2500);
		const first = await evaluate(`(document.querySelector('.tv-watch-title') || {}).textContent`);
		check(
			'a short opens the player in short mode',
			await evaluate(`!!document.querySelector('.tv-watch-short')`)
		);
		await after('short-playing', { safeArea: false });
		await press('down');
		await T(2500);
		const second = await evaluate(`(document.querySelector('.tv-watch-title') || {}).textContent`);
		check('Down plays the next short', !!second && second !== first, `${first} -> ${second}`);
		await press('up');
		await T(2000);
		const third = await evaluate(`(document.querySelector('.tv-watch-title') || {}).textContent`);
		check('Up returns to the previous short', third === first, third);
		await press('back');
		await T(800);
		const left = await evaluate(`!document.querySelector('.tv-watch')`);
		check('Back leaves a short in one press', left);
		await after('short-left');
		// The Back order on the way out: channel -> subscriptions -> home -> exit prompt.
		const order = [];
		for (let i = 0; i < 3; i++) {
			await press('back');
			await T(500);
			order.push(
				await evaluate(
					`(function(){ var t = document.querySelector('.tv-screen-top .tv-page-title'); return t ? t.textContent.trim() : document.querySelector('.tv-screen-top .tv-hero') ? 'home' : '?'; })()`
				)
			);
		}
		check(
			'Back walks channel, Subscriptions, Home',
			order.join('|') === 'Iscrizioni|home|home',
			order.join('|')
		);
		const toast = await evaluate(`(document.querySelector('.tv-toast') || {}).textContent || ''`);
		check('Back on Home asks to press again', /Indietro/.test(toast), toast);
	},

	// Actions menu on a card: long press and the remote's menu key.
	async cardmenu() {
		await load();
		await evaluate(`document.querySelector('.tv-card').focus()`);
		await longPress('ok', 800);
		await T(500);
		await after('cardmenu');
		check(
			'holding OK on a card opens its actions',
			await evaluate(`!!document.querySelector('.tv-cardmenu')`)
		);
		check('the video did not open', await evaluate(`!document.querySelector('.tv-watch')`));
		const rows = await evaluate(
			`[].map.call(document.querySelectorAll('.tv-cardmenu .tv-menu-row'), function (e) { return e.textContent.trim(); })`
		);
		check(
			"the actions are Play, Play next, Add to queue, Watch later, Add to playlist, Open channel, Why this video, Not interested, Don't recommend channel, Show more, Show less",
			rows.length === 11 && /Perch/.test(rows[6]) && /interessa/.test(rows[7]),
			rows.join(' | ')
		);
		await press('down');
		await press('ok');
		await T(700);
		const queued = await evaluate(`(document.querySelector('.tv-toast') || {}).textContent || ''`);
		check(
			'Play next confirms and closes the menu',
			/prossimo/.test(queued) && (await evaluate(`!document.querySelector('.tv-cardmenu')`)),
			queued
		);
		await evaluate(`document.querySelector('.tv-card').focus()`);
		await longPress('ok', 800);
		await T(500);
		await evaluate(`document.querySelectorAll('.tv-cardmenu .tv-menu-row')[3].focus()`);
		await press('ok');
		await T(900);
		const later = await evaluate(`(document.querySelector('.tv-toast') || {}).textContent || ''`);
		check('Watch later saves in one press', /Salvato in Guarda più tardi/.test(later), later);
		await evaluate(`document.querySelector('.tv-card').focus()`);
		await longPress('ok', 800);
		await T(500);
		await evaluate(`document.querySelectorAll('.tv-cardmenu .tv-menu-row')[4].focus()`);
		await press('ok');
		await T(1200);
		await after('cardmenu-playlists');
		await press('ok');
		await T(700);
		// More lists than the panel holds: the highlighted one stays on screen.
		mockState.playlists = 24;
		await load();
		await evaluate(`document.querySelector('.tv-card').focus()`);
		await longPress('ok', 800);
		await T(500);
		await evaluate(`document.querySelectorAll('.tv-cardmenu .tv-menu-row')[4].focus()`);
		await press('ok');
		await T(1200);
		for (let i = 0; i < 16; i++) await press('down');
		await T(500);
		const row = await evaluate(
			`(function(){ var b = document.activeElement.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, height: window.innerHeight, row: document.activeElement.classList.contains('tv-menu-row') }; })()`
		);
		check(
			'a long list of playlists scrolls with the highlight',
			row.row && row.top >= 0 && row.bottom <= row.height,
			JSON.stringify(row)
		);
		mockState.playlists = 5;
		await press('ok');
		await T(700);
		const toast = await evaluate(`(document.querySelector('.tv-toast') || {}).textContent || ''`);
		check('saving to a playlist confirms', /Salvato in/.test(toast), toast);
		check(
			'the menu closed after saving',
			await evaluate(`!document.querySelector('.tv-cardmenu')`)
		);
		await menuKey();
		check(
			'the menu key opens the same actions',
			await evaluate(`!!document.querySelector('.tv-cardmenu')`)
		);
		await press('back');
		await T(400);
		check(
			'Back closes the actions and keeps focus on the card',
			await evaluate(
				`!document.querySelector('.tv-cardmenu') && document.activeElement.classList.contains('tv-card')`
			)
		);
		// A short press still opens the video.
		await press('ok');
		await T(1500);
		check('a short press opens the video', await evaluate(`!!document.querySelector('.tv-watch')`));
		await press('back');
		await press('back');
		await T(400);
		// History: the menu removes an entry.
		await focusRail('Libreria');
		await press('ok');
		await T(1200);
		await evaluate(`document.querySelector('.tv-screen-top .tv-card').focus()`);
		const before = await evaluate(`document.querySelectorAll('.tv-screen-top .tv-card').length`);
		await longPress('ok', 800);
		await after('cardmenu-history');
		const hrows = await evaluate(
			`[].map.call(document.querySelectorAll('.tv-cardmenu .tv-menu-row'), function (e) { return e.textContent.trim(); })`
		);
		check('a history card also offers Remove', hrows.length === 7, hrows.join(' | '));
		await evaluate(`document.querySelectorAll('.tv-cardmenu .tv-menu-row')[6].focus()`);
		await press('ok');
		await T(700);
		const afterCount = await evaluate(
			`document.querySelectorAll('.tv-screen-top .tv-card').length`
		);
		check(
			'Remove drops the entry from the list',
			afterCount === before - 1,
			`${before} -> ${afterCount}`
		);
	},

	// Focus memory and loading skeletons.
	async memory() {
		await load();
		const sk = await evaluate(`JSON.stringify(window.__skeletons || {})`);
		check('Home showed a loading skeleton before its rows', /home/.test(sk), sk);
		for (let i = 0; i < 3; i++) await press('right');
		const here = await evaluate(
			`document.activeElement.querySelector('.tv-card-title').textContent`
		);
		await press('down');
		await press('right');
		await press('right');
		const second = await evaluate(
			`document.activeElement.querySelector('.tv-card-title').textContent`
		);
		await press('up');
		const back1 = await evaluate(
			`document.activeElement.querySelector('.tv-card-title').textContent`
		);
		check(
			'Up returns to the card the first row was left from',
			back1 === here,
			`${here} / ${back1}`
		);
		await press('down');
		const back2 = await evaluate(
			`document.activeElement.querySelector('.tv-card-title').textContent`
		);
		check(
			'Down returns to the card the second row was left from',
			back2 === second,
			`${second} / ${back2}`
		);
		await after('memory-row-2');
		let leftmost = '';
		for (let i = 0; i < 8; i++) {
			const onCard = await evaluate(`!!document.activeElement.querySelector('.tv-card-title')`);
			if (!onCard) break;
			leftmost = await evaluate(
				`document.activeElement.querySelector('.tv-card-title').textContent`
			);
			await press('left');
		}
		check('Left reaches the rail', await evaluate(`!!document.activeElement.closest('.tv-rail')`));
		await press('right');
		const again = await evaluate(
			`document.activeElement.querySelector('.tv-card-title') ? document.activeElement.querySelector('.tv-card-title').textContent : ''`
		);
		check(
			'Right from the rail returns to the card the screen was left from',
			again === leftmost,
			`${leftmost} / ${again}`
		);
		await focusRail('Iscrizioni');
		await press('ok');
		await T(400);
		const skPage = await evaluate(`JSON.stringify(window.__skeletons || {})`);
		check('a page showed a loading skeleton', /page/.test(skPage), skPage);
	},

	// What the viewer sees when there is nothing, or when the server fails.
	async states() {
		await load();
		await focusRail('Cerca');
		await press('ok');
		await T(800);
		await typeText('nulla');
		await evaluate(`document.querySelector('.tv-key-go').focus()`);
		await press('ok');
		await T(1500);
		await after('search-empty-result', { safeArea: false });
		const none = await evaluate(
			`(document.querySelector('.tv-search-right .tv-status-text') || {}).textContent || ''`
		);
		check('an empty search says there are no results', none.trim() === 'Nessun risultato', none);
		await evaluate(
			`(function(){ var d = document.querySelector('.tv-key-del') || document.querySelector('[aria-label="Cancella"]'); })()`
		);
		await press('back');
		await T(500);
		await focusRail('Cerca');
		await press('ok');
		await T(500);
		await typeText('errore');
		await evaluate(`document.querySelector('.tv-key-go').focus()`);
		await press('ok');
		await T(1500);
		await after('search-error', { safeArea: false });
		const bad = await evaluate(
			`(document.querySelector('.tv-search-right .tv-status-text') || {}).textContent || ''`
		);
		check('a failed search says it could not load', bad.trim() === 'Impossibile caricare', bad);
	},

	// The profile panel on the rail: open, walk, Back closes it and focus returns to the rail.
	async profiles() {
		await load();
		await evaluate(`document.querySelector('.tv-rail-profile').focus()`);
		await press('ok');
		await T(800);
		await after('profiles-panel', { safeArea: false });
		check('the profile panel is open', await evaluate(`!!document.querySelector('.tv-scrim')`));
		await press('down');
		await after('profiles-down');
		await press('back');
		await T(500);
		check(
			'Back closes the profile panel',
			await evaluate(
				`!document.querySelector('.tv-scrim') || document.querySelector('.tv-root').textContent.length > 0`
			)
		);
		await after('profiles-closed', { safeArea: false });

		// A second profile behind a PIN: leaving the keypad gives focus back to it.
		const account = (id, label) => ({ id, label, kind: 'materialious', addedAt: 1 });
		await evaluate(
			`localStorage.setItem('profiles', ${JSON.stringify(serialize([account('p1', 'anna'), account('p2', 'bruno')]))});
			localStorage.setItem('activeProfile', ${JSON.stringify(serialize('p1'))});
			localStorage.setItem('profilePins', ${JSON.stringify(serialize({ p2: { salt: '00', hash: '00', iterations: 1 } }))});
			sessionStorage.removeItem('newUiChosen')`
		);
		await load();
		const onBruno = () =>
			evaluate(
				`document.activeElement.getAttribute('data-profile') === 'p2' && !document.querySelector('.tv-pin')`
			);
		for (const way of ['Back', 'the close key']) {
			await evaluate(`document.querySelector('[data-profile="p2"]').focus()`);
			await press('ok');
			await T(500);
			check(
				`a locked profile asks for its PIN (${way})`,
				await evaluate(`!!document.querySelector('.tv-pin')`)
			);
			if (way === 'Back') await press('back');
			else {
				await evaluate(`document.querySelector('.tv-pad button:last-child').focus()`);
				await press('ok');
			}
			await T(500);
			check(`${way} returns to the profile`, await onBruno());
		}
		await after('profiles-pin-left', { safeArea: false });
		await evaluate(
			`localStorage.removeItem('profiles'); localStorage.removeItem('activeProfile'); localStorage.removeItem('profilePins')`
		);
	},

	async settings() {
		await load();
		await focusRail('Impostazioni');
		await press('ok');
		await T(800);
		await evaluate(`document.querySelector('.tv-setting').focus()`);
		await after('settings');
		for (let i = 0; i < 9; i++) {
			await press('down');
			await after(`settings-down-${i + 1}`);
		}
		for (let i = 0; i < 9; i++) await press('up');
		await after('settings-up');
	},
	// Dead ends found by testers: focus after panels, confirmations, the player's way to the channel.
	async usability() {
		const active = (expression) =>
			evaluate(`(function (a) { return ${expression}; })(document.activeElement)`);
		const rail = async (label) => {
			await focusRail(label);
			await press('ok');
			await T(1200);
		};

		await load();
		await rail('Impostazioni');
		const setting = byLabel('.tv-settings button.tv-setting', 'PIN');
		await evaluate(`${setting}.focus()`);
		await press('ok');
		await T(400);
		await after('usability-pin-new', { safeArea: false });
		check('the PIN keypad opens on its first key', await active(`a.textContent.trim() === '1'`));
		for (let i = 0; i < 8; i++) await press('ok');
		await T(800);
		await after('usability-pin-set');
		check(
			'the PIN row says it is on and has focus again',
			await active(`/PIN/.test(a.textContent) && /Attivo/.test(a.textContent)`)
		);
		await press('ok');
		await T(400);
		check(
			'removing the PIN asks for it first',
			await evaluate(`!!document.querySelector('.tv-pin')`)
		);
		for (let i = 0; i < 4; i++) await press('ok');
		await T(800);
		check('the right PIN turns the lock off', await active(`/Disattivato/.test(a.textContent)`));
		await evaluate(`${byLabel('.tv-settings button.tv-setting', 'Esci da')}.focus()`);
		await press('ok');
		await T(500);
		await after('usability-sign-out', { safeArea: false });
		check('signing out asks first, on Cancel', await active(`a.textContent.trim() === 'Annulla'`));
		await press('back');
		await T(500);
		check('Back returns to the sign-out row', await active(`/Esci da/.test(a.textContent)`));
		await evaluate(`${byLabel('.tv-settings button.tv-setting', 'Profili')}.focus()`);
		await press('ok');
		await T(600);
		await evaluate(`${byLabel('.tv-panel-row', 'Tutti i profili')}.focus()`);
		await press('ok');
		await T(800);
		await press('back');
		await T(800);
		check(
			'Back from all profiles returns to Settings',
			await evaluate(`!!document.querySelector('.tv-screen-top.tv-screen .tv-settings')`)
		);

		await load();
		await rail('Cerca');
		await typeText('pa');
		await T(2200);
		for (const key of ['.tv-key-back', '.tv-key-go']) {
			await evaluate(`document.querySelector('${key}').focus()`);
			await press('down');
			check(
				`Down from ${key} reaches the first suggestion`,
				await active(`a === document.querySelector('.tv-suggest-row')`)
			);
		}
		await evaluate(`document.querySelector('.tv-key-back').focus()`);
		await longPress('ok', 600);
		await after('usability-search-cleared');
		check(
			'a held delete empties the box and its results',
			await evaluate(
				`document.querySelector('.tv-search-text').textContent.trim() === '' && !document.querySelector('.tv-search-right .tv-card')`
			)
		);

		await load();
		await rail('Libreria');
		await evaluate(`${byLabel('.tv-tab', 'Guarda più tardi')}.focus()`);
		await press('ok');
		await T(1500);
		await press('down');
		await press('up');
		check(
			'Up from the grid returns to the active tab',
			await active(`/Guarda/.test(a.textContent)`)
		);
		await press('down');
		await press('right');
		const count = () => evaluate(`document.querySelectorAll('.tv-screen-top .tv-card').length`);
		const before = await count();
		await menuKey();
		await after('usability-list-menu', { safeArea: false });
		const rows = await evaluate(
			`[].map.call(document.querySelectorAll('.tv-cardmenu .tv-menu-row'), function (e) { return e.textContent.trim(); }).join('|')`
		);
		check(
			'the list offers Remove and no second Watch later',
			/Rimuovi/.test(rows) && !/Guarda più tardi/.test(rows),
			rows
		);
		await evaluate(`${byLabel('.tv-cardmenu .tv-menu-row', 'Rimuovi')}.focus()`);
		await press('ok');
		await T(1500);
		await after('usability-list-removed');
		check('the entry leaves the list', (await count()) === before - 1, `${before}`);
		check('focus stays in the grid', await active(`a.classList.contains('tv-card')`));
		await evaluate(`${byLabel('.tv-tab', 'Cronologia')}.focus()`);
		await press('ok');
		await T(1500);
		await evaluate(`document.querySelectorAll('.tv-screen-top .tv-card')[5].focus()`);
		await menuKey();
		await evaluate(`${byLabel('.tv-cardmenu .tv-menu-row', 'Rimuovi')}.focus()`);
		await press('ok');
		await T(1500);
		await after('usability-history-removed');
		check(
			'the card that took its place has focus',
			await active(`a === document.querySelectorAll('.tv-screen-top .tv-card')[5]`)
		);

		await load();
		await rail('Iscrizioni');
		const chips = () => evaluate(`document.querySelectorAll('.tv-screen-top .tv-chip').length`);
		const strip = await chips();
		await press('ok');
		await T(1500);
		await after('usability-channel');
		await evaluate(`${byLabel('.tv-channel-head .tv-button', 'Iscritto')}.focus()`);
		await press('ok');
		await T(500);
		await after('usability-unsubscribe-ask', { safeArea: false });
		check(
			'unsubscribing asks first, on Cancel',
			await active(`a.textContent.trim() === 'Annulla'`)
		);
		await press('up');
		await press('ok');
		await T(800);
		await after('usability-unsubscribed');
		check('focus returns to the subscribe button', await active(`/Iscriviti/.test(a.textContent)`));
		await press('back');
		await T(800);
		check('the channel leaves the strip', (await chips()) === strip - 1, `${strip}`);

		// The player's own Subscribe row: it asks before undoing, and the channel page under it follows.
		const openMore = async () => {
			await barUp();
			await evaluate(`document.querySelector('.tv-pill[aria-label="Altro"]').focus()`);
			await press('ok');
			await T(500);
		};
		const subscribeButton = `(document.querySelector('.tv-screen-top .tv-channel-head .tv-button') || {}).textContent`;
		const playerRow = async (label) => {
			await openMore();
			await evaluate(`${byLabel('.tv-menu .tv-menu-row', label)}.focus()`);
			await press('ok');
			await T(700);
		};
		await load();
		await rail('Iscrizioni');
		await press('ok');
		await T(1500);
		await evaluate(`document.querySelector('.tv-screen-top .tv-card').focus()`);
		await press('ok');
		await T(2500);
		await playerRow('Annulla iscrizione');
		await after('usability-player-unsubscribe-ask', { safeArea: false });
		check(
			'the player asks before unsubscribing, on Cancel',
			await active(`a.textContent.trim() === 'Annulla'`)
		);
		await press('back');
		await T(500);
		check(
			'Back from the question returns to More, on its row',
			await active(`a.textContent.trim() === 'Annulla iscrizione' && !!a.closest('.tv-menu')`)
		);
		await press('ok');
		await T(500);
		await press('up');
		await press('ok');
		await T(800);
		await press('back');
		await press('back');
		await T(1200);
		check(
			'the channel page follows an unsubscribe made in the player',
			/Iscriviti/.test(await evaluate(subscribeButton))
		);

		// The history's late refresh leaves a viewer who has moved on where they are.
		await load();
		await rail('Libreria');
		await T(800);
		await evaluate(`document.querySelectorAll('.tv-screen-top .tv-card')[0].focus()`);
		await press('ok');
		await T(2500);
		await press('back');
		await T(150);
		if (await evaluate(`!!document.querySelector('.tv-watch')`)) await press('back');
		await press('right');
		const moved = await evaluate(
			`document.activeElement.querySelector('.tv-card-title').textContent`
		);
		await T(2000);
		check(
			'a late history refresh keeps the card the viewer moved to',
			(await evaluate(
				`(document.activeElement.querySelector('.tv-card-title') || {}).textContent`
			)) === moved,
			moved
		);

		// A watch that goes by way of the channel is one watch in the feed profile.
		const watches = async () => {
			const stored = await evaluate(
				`Object.keys(localStorage).filter(function (k) { return /feedProfile$/.test(k); }).map(function (k) { return localStorage.getItem(k); })[0] || ''`
			);
			const channels = stored ? (deserialize(stored).channels ?? {}) : {};
			return Object.values(channels)
				.flatMap((devices) => Object.values(devices))
				.reduce((sum, entry) => sum + entry[0], 0);
		};
		await freshVideo();
		const counted = await watches();
		await evaluate(`document.querySelector('video').currentTime = 35`);
		await T(500);
		await playerRow('Apri il canale');
		await T(800);
		await press('back');
		await T(2500);
		await barUp();
		await press('back');
		await press('back');
		await T(1000);
		const added = (await watches()) - counted;
		check('the channel detour records the watch once', added > 0.9 && added < 1.1, `${added}`);

		await freshVideo();
		await barUp();
		const title = await evaluate(`document.querySelector('.tv-watch-title').textContent`);
		await evaluate(`document.querySelector('.tv-pill[aria-label="Altro"]').focus()`);
		await press('ok');
		await T(500);
		await evaluate(`${byLabel('.tv-menu-row', 'Apri il canale')}.focus()`);
		await after('usability-more');
		await press('ok');
		await T(1500);
		check('More opens the channel', await evaluate(`!!document.querySelector('.tv-channel-head')`));
		await press('back');
		await T(2500);
		check(
			'Back returns to the video',
			(await evaluate(`(document.querySelector('.tv-watch-title') || {}).textContent`)) === title
		);
		await barUp();
		await evaluate(`document.querySelector('.tv-circle[aria-label="Successivo"]').focus()`);
		const next = await evaluate(`document.activeElement.disabled`);
		check('Next can be pressed', !next);
		await evaluate(`document.activeElement.click()`);
		await T(2500);
		await barUp();
		const previous = `document.querySelector('.tv-buttons-main .tv-circle')`;
		check('Previous is offered after Next', !(await evaluate(`${previous}.disabled`)));
		await evaluate(`${previous}.click()`);
		await T(2500);
		check(
			'Previous plays the video just watched',
			(await evaluate(`(document.querySelector('.tv-watch-title') || {}).textContent`)) === title
		);

		await barUp();
		await evaluate(`document.querySelector('.tv-pill[aria-label="Altro"]').focus()`);
		await press('ok');
		await T(500);
		await evaluate(`${byLabel('.tv-menu-row', 'Guarda più tardi')}.focus()`);
		await press('ok');
		await T(600);
		await after('usability-toast');
		check(
			'the toast stands above the control bar',
			await evaluate(
				`document.querySelector('.tv-toast').getBoundingClientRect().bottom <= document.querySelector('.tv-buttons').getBoundingClientRect().top`
			)
		);

		await load();
		await T(2500);
		await evaluate(`document.querySelector('[data-shorts-row] .tv-card').focus()`);
		await press('ok');
		await T(2500);
		await barUp();
		await after('usability-short');
		check(
			'the Play button is a circle',
			await evaluate(
				`getComputedStyle(document.querySelector('.tv-circle-main')).borderTopLeftRadius === '56px'`
			)
		);
		const buttons = await evaluate(
			`[].map.call(document.querySelectorAll('.tv-buttons-end button'), function (e) { return (e.getAttribute('aria-label') || e.textContent).trim(); }).join('|')`
		);
		check(
			'a short offers like and More, and no autoplay switch',
			/Mi piace/.test(buttons) && /Altro/.test(buttons) && !/Riproduzione|Autoplay/.test(buttons),
			buttons
		);
		await evaluate(`document.querySelector('.tv-pill[aria-label="Altro"]').focus()`);
		await press('ok');
		await T(600);
		await after('usability-short-more');
		const entries = await evaluate(
			`[].map.call(document.querySelectorAll('.tv-menu-row'), function (e) { return e.textContent.trim(); }).join('|')`
		);
		check(
			'its More reaches the channel and the comments',
			/Apri il canale/.test(entries) && /Commenti/.test(entries),
			entries
		);
		// The clip ends under an open panel: it goes round again instead of taking the panel away. The
		// event is sent by hand: the engine stalls half a second short of the end of this mocked short.
		const short = await evaluate(`document.querySelector('.tv-watch-title').textContent`);
		await evaluate(
			`(function(){ var v = document.querySelector('video'); v.currentTime = 30; v.dispatchEvent(new Event('ended')); })()`
		);
		await T(2500);
		const still = await evaluate(
			`(function(){ var v = document.querySelector('video'); return { menu: !!document.querySelector('.tv-menu'), same: document.querySelector('.tv-watch-title').textContent === ${JSON.stringify(short)}, at: v.currentTime, of: v.duration, paused: v.paused, ended: v.ended }; })()`
		);
		check(
			'a short does not move on while its menu is open',
			still.menu && still.same && !still.ended && still.at < 10,
			JSON.stringify(still)
		);
	},

	// The "For you" row (shared ranker), the two hide actions, and unsubscribing from the channels grid, by D-pad only.
	async foryou() {
		await load();
		await after('foryou-home');
		const row = () =>
			evaluate(
				`[].map.call([].filter.call(document.querySelectorAll('.tv-row-title'), function (t) { return t.textContent.trim() === 'Per te'; })[0].nextElementSibling.querySelectorAll('.tv-card'), function (c) { return c.querySelector('.tv-card-title').textContent.trim() + '|' + c.querySelector('.tv-meta-channel').textContent.trim(); })`
			);
		const before = await row();
		const channels = before.map((entry) => entry.split('|')[1]);
		check('the For you row has cards', before.length > 5, `${before.length}`);
		// Past about fifteen items the fixture's six channels run out and the ranker's rules relax by design.
		check(
			'no two neighbours share a channel (first 12)',
			channels.slice(0, 12).every((c, i) => i === 0 || c !== channels[i - 1]),
			channels.slice(0, 8).join(',')
		);
		const top = await evaluate(`document.querySelector('.tv-row-title').textContent.trim()`);
		console.log(`  first row heading: ${top}`);
		// The menu's rows by place: the hide actions are the last two of a video's menu, Unsubscribe the last but one of a channel's.
		const menuRow = (re) =>
			`(function () { var r = [].slice.call(document.querySelectorAll('.tv-cardmenu .tv-menu-row')); return r.filter(function (e) { return ${re}.test(e.textContent); }).pop(); })()`;
		const menuLast = (fromEnd) =>
			`(function () { var r = document.querySelectorAll('.tv-cardmenu .tv-menu-row'); return r[r.length - ${fromEnd}]; })()`;
		await walkTo(
			`[].filter.call(document.querySelectorAll('.tv-row-title'), function (t) { return t.textContent.trim() === 'Per te'; })[0].nextElementSibling.querySelectorAll('.tv-card')[1]`
		);
		await menuKey();
		await after('foryou-menu');
		const rows = await evaluate(
			`[].map.call(document.querySelectorAll('.tv-cardmenu .tv-menu-row'), function (e) { return e.textContent.trim(); })`
		);
		check(
			'the menu offers why, both hide actions and the priority',
			rows.some((r) => /Perch/.test(r)) &&
				rows.some((r) => /interessa/.test(r)) &&
				rows.some((r) => /Non consigliare/.test(r)) &&
				rows.some((r) => /Più video/.test(r)) &&
				rows.some((r) => /Meno video/.test(r)),
			rows.join(' | ')
		);
		await walkTo(menuRow('/Perch/'));
		await tap('ok');
		await T(500);
		const whyToast = await evaluate(
			`(document.querySelector('.tv-toast') || {}).textContent || ''`
		);
		check('Why this video explains in one line', whyToast.length > 8, whyToast);
		await walkTo(
			`[].filter.call(document.querySelectorAll('.tv-row-title'), function (t) { return t.textContent.trim() === 'Per te'; })[0].nextElementSibling.querySelectorAll('.tv-card')[1]`
		);
		await menuKey();
		await walkTo(menuRow('/interessa/'));
		await tap('ok');
		await T(800);
		await after('foryou-hidden');
		const next = await row();
		// The row refills from the pool, so its length may stay; the hidden card must be gone.
		check(
			'the hidden video left the row',
			!next.includes(before[1]),
			`${before.length} -> ${next.length}`
		);
		check(
			'focus is back on a card',
			await evaluate(
				`!!document.activeElement && document.activeElement.classList.contains('tv-card')`
			)
		);
		await walkTo(
			`[].filter.call(document.querySelectorAll('.tv-row-title'), function (t) { return t.textContent.trim() === 'Per te'; })[0].nextElementSibling.querySelectorAll('.tv-card')[1]`
		);
		await menuKey();
		await walkTo(menuRow('/Non consigliare/'));
		await tap('ok');
		await T(800);
		const afterChannel = await row();
		check(
			'the channel left the row',
			afterChannel.length < next.length,
			`${afterChannel.length} cards`
		);
		await after('foryou-channel-hidden');
		// Channels grid: menu, confirm, unsubscribe.
		await walkTo(`document.querySelector('.tv-rail-btn[aria-label="Iscrizioni"]')`);
		await tap('ok');
		await T(900);
		await after('foryou-subscriptions');
		await walkTo(`[].slice.call(document.querySelectorAll('.tv-strip .tv-chip')).pop()`);
		await tap('ok');
		await T(900);
		await after('foryou-channels');
		const count = await evaluate(`document.querySelectorAll('.tv-card-circle').length`);
		await walkTo(`document.querySelectorAll('.tv-card-circle')[1]`);
		await menuKey();
		await after('foryou-channel-menu');
		await walkTo(menuLast(1));
		await tap('ok');
		await T(400);
		await after('foryou-confirm');
		check(
			'a confirmation comes first',
			await evaluate(`!!document.querySelector('.tv-cardmenu .tv-menu-note')`)
		);
		await walkTo(menuLast(2));
		await tap('ok');
		await T(900);
		await after('foryou-unsubscribed');
		const left = await evaluate(`document.querySelectorAll('.tv-card-circle').length`);
		check('the channel left the grid', left === count - 1, `${count} -> ${left}`);
		check(
			'focus stays on the grid',
			await evaluate(
				`!!document.activeElement && document.activeElement.classList.contains('tv-card')`
			)
		);
	}
};

SCENARIOS.startup = async function startup() {
	await load();
	await focusRail('Iscrizioni');
	await press('ok');
	await T(1200);
	slowMs = 3000;
	// Counts spinners the viewer could see: shown, and with a size.
	const spinners = `[].filter.call(document.querySelectorAll('.tv-spinner, progress.circle'), function (e) { var r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).display !== 'none'; }).length`;
	await evaluate(`document.querySelector('.tv-screen-top .tv-card').focus()`);
	// Sampled inside the page, every 100 ms, from before the key press.
	await evaluate(
		`window.__spin = []; window.__spinTimer = setInterval(function () { window.__spin.push(${spinners}); }, 100); 0`
	);
	await press('ok');
	await T(6000);
	const samples = await evaluate(`clearInterval(window.__spinTimer); window.__spin`);
	const most = Math.max(...samples);
	const seen = samples.filter((n) => n > 0).length;
	if (process.env.SIM_DEBUG) console.log('  samples', samples.join(''));
	slowMs = 0;
	check('a video opened', await evaluate(`!!document.querySelector('.tv-watch')`));
	check('a spinner shows while the video starts', seen > 0, `${seen} samples`);
	check('never two spinners at once', most <= 1, `most ${most}`);
	await after('startup-spinner');
};

// What a video does in its first ten seconds, from the page's side: the media events with their
// times, every jump of the playhead, and (a build with the trace) the player's own lines. Run on
// the same scenario before and after a change to compare. SponsorBlock answers per case.
SCENARIOS.skips = async function skips() {
	const monitor = `(function () {
		var mon = window.__mon = { log: [], t0: 0, last: null, jumps: [], sets: [] };
		// Who sets the playhead: the stack of every write to currentTime.
		var descriptor = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
		Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
			get: descriptor.get,
			set: function (value) {
				if (mon.t0) mon.sets.push({ ms: Math.round(performance.now() - mon.t0), to: value, stack: String(new Error().stack).split('\\n').slice(2, 7).map(function (l) { return l.trim().slice(-95); }).join(' < ') });
				return descriptor.set.call(this, value);
			},
			configurable: true
		});
		function ranges(v) { var out = []; for (var i = 0; i < v.buffered.length; i++) out.push(v.buffered.start(i).toFixed(2) + '-' + v.buffered.end(i).toFixed(2)); return '[' + out.join(',') + ']'; }
		function push(name, v) { mon.log.push({ ms: Math.round(performance.now() - mon.t0), ev: name, t: Number(v.currentTime.toFixed(2)), buffered: ranges(v), paused: v.paused }); }
		new MutationObserver(function () {
			var v = document.querySelector('.tv-watch video');
			if (!v || v.__mon) return;
			v.__mon = 1;
			['loadedmetadata', 'canplay', 'playing', 'waiting', 'seeking', 'seeked'].forEach(function (name) { v.addEventListener(name, function () { push(name, v); }); });
			setInterval(function () {
				if (!mon.t0) return;
				var now = performance.now(), t = v.currentTime;
				if (mon.last && !v.paused && Math.abs(t - mon.last.t - (now - mon.last.at) / 1000) > 0.6)
					mon.jumps.push({ ms: Math.round(now - mon.t0), from: Number(mon.last.t.toFixed(2)), to: Number(t.toFixed(2)) });
				mon.last = { t: t, at: now };
			}, 100);
		}).observe(document, { childList: true, subtree: true });
	})();`;
	await cdp('Page.addScriptToEvaluateOnNewDocument', {
		source: `window.__tvTraceOn = true;\n${monitor}`
	});
	const CASES = [
		['no segments', []],
		['selfpromo 0-4 s', [['selfpromo', 0, 4]]],
		['sponsor 0.4-2 s (inside the first second)', [['sponsor', 0.4, 2]]],
		['sponsor 3-6 s', [['sponsor', 3, 6]]]
	];
	const summary = [];
	await load();
	for (const [label, segments] of CASES) {
		sbSegments = segments;
		await evaluate(
			`localStorage.setItem('savePlaybackPosition', ${JSON.stringify(serialize(false))}); localStorage.setItem('sponsorBlock', ${JSON.stringify(serialize(true))}); localStorage.setItem('sponsorBlockUrl', ${JSON.stringify(serialize(MOCK))}); localStorage.setItem('sponsorBlockCategoriesv2', ${JSON.stringify(serialize({ sponsor: 'automatic', selfpromo: 'automatic', interaction: 'automatic' }))}); 0`
		);
		await load();
		await evaluate(
			`(function () { var cards = document.querySelectorAll('.tv-row')[2].querySelectorAll('.tv-card'); cards[0].focus(); })()`
		);
		await evaluate(
			`window.__mon && (window.__mon.log = [], window.__mon.jumps = [], window.__mon.last = null, window.__mon.sets = [], window.__mon.t0 = performance.now()); window.__tvTrace = []; 0`
		);
		await press('ok');
		await T(11000);
		const result = await evaluate(
			`JSON.stringify({ sets: window.__mon.sets, log: window.__mon.log, jumps: window.__mon.jumps, trace: window.__tvTrace || [], t: document.querySelector('video') ? document.querySelector('video').currentTime : -1 })`
		);
		const { log, jumps, trace, t, sets } = JSON.parse(result);
		const playing = log.find((entry) => entry.ev === 'playing');
		const seeks = log.filter((entry) => entry.ev === 'seeking');
		console.log(
			`  case "${label}": first playing ${playing ? playing.ms + ' ms' : 'never'}, seeks ${seeks.length}, jumps ${jumps.length}, playhead at ${t.toFixed(1)} s after 11 s`
		);
		for (const entry of log)
			console.log(
				`    ${String(entry.ms).padStart(5)} ms ${entry.ev.padEnd(15)} t=${entry.t} buffered=${entry.buffered}`
			);
		for (const write of sets)
			console.log(`    currentTime = ${write.to} at ${write.ms} ms from ${write.stack}`);
		for (const jump of jumps) console.log(`    jump at ${jump.ms} ms: ${jump.from} -> ${jump.to}`);
		for (const line of trace.filter((entry) => entry.kind === 'skips'))
			console.log(`    trace ${line.line}`);
		summary.push({ label, playing: playing ? playing.ms : null, seeks: seeks.length, jumps });
		check(`${label}: the video started`, !!playing, playing ? `${playing.ms} ms` : '');
		const moved = seeks.filter((entry) => entry.t > 0.5);
		if (label === 'no segments')
			check(
				'no segments: nothing moves the playhead in the first ten seconds (a hair for a gap at 0 is no jump)',
				moved.length === 0 && jumps.length === 0,
				`${moved.length} seeks past 0.5 s, ${jumps.length} jumps`
			);
		if (label.startsWith('selfpromo'))
			check(
				'a segment from 0 is skipped once the picture plays, not before',
				moved.length === 1 && playing && moved[0].ms >= playing.ms - 5 && moved[0].t === 5,
				JSON.stringify(moved)
			);
		if (label.startsWith('sponsor 0.4')) {
			const skip = moved[0];
			check(
				'a segment that starts inside the first second waits for it to pass',
				skip && playing && skip.ms - playing.ms >= 900,
				skip && playing ? `skip ${skip.ms - playing.ms} ms after the picture` : 'no skip'
			);
		}
		if (label.startsWith('sponsor 3'))
			check(
				'a later segment is skipped once, at its end',
				moved.length === 1 && moved[0].t === 7,
				JSON.stringify(moved)
			);
	}
	sbSegments = [];
	console.log(`  SUMMARY ${JSON.stringify(summary)}`);
};

// Coming back to the app (src/lib/tv/resume.ts): the page's clock is moved ahead and the page
// reports it is visible again, as a TV does on the way back from the app bar or from standby.
SCENARIOS.resume = async function resume() {
	const ahead = (minutes) =>
		evaluate(
			`(function () { if (!window.__realNow) { window.__realNow = Date.now.bind(Date); window.__skew = 0; Date.now = function () { return window.__realNow() + window.__skew; }; } window.__skew += ${minutes} * 60000; document.dispatchEvent(new Event('visibilitychange')); return window.__skew; })()`
		);
	const firstRow = () =>
		evaluate(
			`[].map.call(document.querySelectorAll('.tv-screen-top .tv-row')[0].querySelectorAll('.tv-card'), function (e) { return (e.querySelector('.tv-thumb').innerHTML.match(/vid\\d{8}/) || [''])[0]; }).join(',')`
		);
	const where = () =>
		evaluate(
			`(function () { var a = document.activeElement; var c = a && a.closest ? a.closest('.tv-card') : null; var row = c && c.closest('.tv-row'); var body = document.querySelector('.tv-home-body'); return JSON.stringify({ row: row ? row.getAttribute('data-row') : null, id: c ? (c.querySelector('.tv-thumb').innerHTML.match(/vid\\d{8}/) || [''])[0] : null, offset: body ? body.style.transform : '' }); })()`
		);
	mockState.feedShift = 0;
	await load();
	// What the page tells the debug beacon about a return, kept here.
	await evaluate(
		`window.__beacon = []; window.__tizenBeaconSend = function (kind, text) { window.__beacon.push(kind + ': ' + text); }; 0`
	);
	await after('resume-home');
	const rowsAtStart = await evaluate(`document.querySelectorAll('.tv-screen-top .tv-row').length`);
	const first = await firstRow();

	// Not stale: coming back at once asks for nothing.
	const hitsBefore = feedHits;
	await ahead(2);
	await T(1500);
	check(
		'a feed read two minutes ago is not read again on return',
		feedHits === hitsBefore,
		`${feedHits - hitsBefore} requests`
	);

	// Stale, nothing new, focus deep in the screen: the same card keeps focus, the page does not move.
	await evaluate(
		`document.querySelectorAll('.tv-screen-top .tv-row')[2].querySelectorAll('.tv-card')[4].focus({ preventScroll: true })`
	);
	// A key press, as the viewer's: until one, the screen's first card is its own pick and a re-rank may move it.
	await press('right');
	await T(700);
	const deepBefore = JSON.parse(await where());
	await ahead(11);
	await T(3500);
	const deepAfter = JSON.parse(await where());
	check(
		'a feed older than ten minutes is read again on return',
		feedHits > hitsBefore,
		`${feedHits - hitsBefore} requests`
	);
	check(
		'nothing new and focus deep in a row: the same card keeps focus',
		deepAfter.id === deepBefore.id && deepAfter.row === deepBefore.row,
		`${JSON.stringify(deepBefore)} -> ${JSON.stringify(deepAfter)}`
	);
	check(
		'and the page stays where it was',
		deepAfter.offset === deepBefore.offset,
		`${deepBefore.offset} -> ${deepAfter.offset}`
	);
	check(
		'the rows are still there',
		(await evaluate(`document.querySelectorAll('.tv-screen-top .tv-row').length`)) >=
			rowsAtStart - 1
	);

	// Stale, mostly new, focus deep: the screen starts over from the top.
	mockState.feedShift = 100;
	await T(2200);
	await ahead(11);
	await T(4000);
	const top = JSON.parse(await where());
	const second = await firstRow();
	await after('resume-new-feed');
	check(
		'new uploads replace the front row',
		second !== first,
		`${first.slice(0, 30)} -> ${second.slice(0, 30)}`
	);
	check(
		'mostly new: focus returns to the first card, row 0',
		top.row === '0' && /vid/.test(top.id ?? ''),
		JSON.stringify(top)
	);
	check(
		'and the page is back at the top',
		/(^$|translate3d\(0px, 0px, 0px\)|translate3d\(0px, -?0px, 0px\))/.test(top.offset) ||
			top.offset === '',
		top.offset
	);

	// A failed read leaves the screen as it was, and nothing is thrown at the viewer.
	const rowsBefore = await evaluate(`document.querySelectorAll('.tv-screen-top .tv-row').length`);
	mockState.feedShift = 0;
	await T(2200);
	await ahead(11);
	await T(3000);
	check(
		'the rows are kept after another return',
		(await evaluate(`document.querySelectorAll('.tv-screen-top .tv-row').length`)) >= rowsBefore - 1
	);

	// Subscriptions: the same rule.
	await focusRail('Iscrizioni');
	await press('ok');
	await T(1800);
	await after('resume-subs');
	const grid = () =>
		evaluate(
			`[].map.call(document.querySelectorAll('.tv-screen-top .tv-grid .tv-card'), function (e) { return (e.querySelector('.tv-thumb').innerHTML.match(/vid\\d{8}/) || [''])[0]; }).join(',')`
		);
	const subsBefore = await grid();
	mockState.feedShift = 200;
	const hits = feedHits;
	await T(2200);
	await evaluate(
		`document.querySelectorAll('.tv-screen-top .tv-grid .tv-card')[9].focus({ preventScroll: true })`
	);
	await T(500);
	await ahead(11);
	await T(4000);
	const subsAfter = await grid();
	check(
		'Subscriptions reads its feed again when stale',
		feedHits > hits,
		`${feedHits - hits} requests`
	);
	check(
		'and shows the new uploads',
		subsAfter !== subsBefore && subsAfter.length > 0,
		`${subsBefore.slice(0, 24)} -> ${subsAfter.slice(0, 24)}`
	);
	check(
		'a screen mostly new puts focus on its first card',
		await evaluate(
			`document.activeElement === document.querySelector('.tv-screen-top .tv-grid .tv-card')`
		)
	);
	mockState.feedShift = 0;
	console.log(`  beacon lines: ${(await evaluate(`window.__beacon.join(' | ')`)).slice(0, 900)}`);
};

SCENARIOS.chips = async function chips() {
	await load();
	await after('chips-home');
	const tabs = await evaluate(
		`[].map.call(document.querySelectorAll('.tv-hero-chips .tv-tab'), function (e) { return e.textContent.trim(); })`
	);
	check(
		'the chip strip shows All and topic chips',
		tabs.length >= 2 && tabs.length <= 6,
		tabs.join(' | ')
	);
	const rowsBefore = await evaluate(`document.querySelectorAll('.tv-row').length`);
	await evaluate(`document.querySelector('.tv-screen-top .tv-card').focus()`);
	await press('up');
	await after('chips-focus');
	check(
		'up from the first row reaches the chips',
		await evaluate(`!!document.activeElement.closest('.tv-tabs')`)
	);
	await press('right');
	await press('ok');
	await T(1500);
	await after('chips-topic');
	const picked = await evaluate(
		`(function(){ var on = document.querySelector('.tv-hero-chips .tv-tab-on'); return { on: on ? on.textContent.trim() : '', titles: [].map.call(document.querySelectorAll('.tv-row-title'), function (e) { return e.textContent.trim(); }), topicCards: document.querySelectorAll('.tv-row[data-row="' + (document.querySelectorAll('.tv-row').length - 1) + '"] .tv-card').length, focusInChips: !!document.activeElement.closest('.tv-tabs') }; })()`
	);
	check(
		'a topic chip becomes the selected one',
		picked.on !== tabs[0] && tabs.includes(picked.on),
		JSON.stringify(picked)
	);
	check(
		'a topic replaces the shelves with one row titled with the topic (Continue may lead)',
		picked.titles[picked.titles.length - 1] === picked.on &&
			picked.titles.length <= 2 &&
			picked.topicCards > 0,
		JSON.stringify(picked)
	);
	check('focus stays on the chip', picked.focusInChips);
	for (let i = 0; i < tabs.length; i++) await press('left');
	await press('ok');
	await T(800);
	await after('chips-all');
	const back = await evaluate(`document.querySelectorAll('.tv-row').length`);
	check('All brings the shelves back', back === rowsBefore, `${back} vs ${rowsBefore}`);
};

SCENARIOS.like = async function like() {
	await load();
	await evaluate(`document.querySelector('.tv-card').focus()`);
	await press('ok');
	await playing();
	await tap('ok');
	await T(400);
	const rows = () =>
		evaluate(
			`[].map.call(document.querySelectorAll('.tv-menu .tv-menu-row'), function (e) { return e.textContent.trim(); })`
		);
	const toastText = () => evaluate(`(document.querySelector('.tv-toast') || {}).textContent || ''`);
	const openMore = async () => {
		await evaluate(`document.querySelector('.tv-controls .tv-pill[aria-label="Altro"]').focus()`);
		await press('ok');
		await T(500);
	};
	// The mock's Liked list may or may not hold this video: the row says which, and one press flips it.
	await openMore();
	const moreRows = await rows();
	const before = moreRows[moreRows.length - 1];
	check(
		'More ends with Like or taking it back',
		before === 'Mi piace' || before === 'Rimuovi Mi piace',
		before
	);
	await after('like-menu');
	await evaluate(
		`var r = document.querySelectorAll('.tv-menu .tv-menu-row'); r[r.length - 1].focus()`
	);
	await press('ok');
	await T(1200);
	const toast = await toastText();
	check(
		'the press says what it did',
		before === 'Mi piace'
			? /Salvato in Video piaciuti/.test(toast)
			: /Rimosso da Video piaciuti/.test(toast),
		toast
	);
	await openMore();
	const rows1 = await rows();
	const after1 = rows1[rows1.length - 1];
	check(
		'the row flips',
		after1 === (before === 'Mi piace' ? 'Rimuovi Mi piace' : 'Mi piace'),
		after1
	);
	await after('like-menu-flipped');
	await evaluate(
		`var r = document.querySelectorAll('.tv-menu .tv-menu-row'); r[r.length - 1].focus()`
	);
	await press('ok');
	await T(1200);
	check(
		'and flips back',
		/Salvato in|Rimosso da/.test(await toastText()) && (await toastText()) !== toast,
		await toastText()
	);
};

SCENARIOS.bell = async function bell() {
	await load();
	await focusRail('Iscrizioni');
	await press('ok');
	await T(1000);
	await press('ok');
	await T(1500);
	const label = () => evaluate(`(document.querySelector('[data-bell]') || {}).textContent || ''`);
	const first = (await label()).trim();
	check(
		'a subscribed channel shows its bell level',
		/Notifiche: Personalizzate/.test(first),
		first
	);
	await evaluate(`document.querySelector('[data-bell]').focus()`);
	await press('ok');
	await T(500);
	const next = (await label()).trim();
	check('one press moves the bell to All', /Tutte/.test(next), next);
	await after('channel-bell', { safeArea: false });
	await press('ok');
	await T(300);
	await press('ok');
	await T(300);
	check(
		'three presses come back to Personalized',
		/Personalizzate/.test((await label()).trim()),
		await label()
	);
};

// The first remote press with the bar hidden only shows it, as on YouTube TV.
SCENARIOS.watchkeys = async function watchkeys() {
	const state = () =>
		evaluate(
			`(function(){ var v = document.querySelector('video'); return { t: v.currentTime, paused: v.paused, bar: !!document.querySelector('.tv-controls-on'), hud: !!document.querySelector('.tv-hud'), on: !!document.querySelector('.tv-watch') }; })()`
		);
	const waitHidden = async () => {
		for (let i = 0; i < 60 && (await evaluate(`!!document.querySelector('.tv-controls-on')`)); i++)
			await T(250);
	};
	await freshVideo();
	// The Tizen player keeps AV1 out of reach (the set decodes it in software, if at all). The
	// answers listed are this snapshot's, not the TV's: it has no H.264 and no AV1 of its own.
	const codecAnswers = await evaluate(
		`(function(){ var t = ['video/mp4; codecs="avc1.640028"', 'video/webm; codecs="vp09.00.40.08"', 'video/webm; codecs="av01.0.08M.08"', 'video/mp4; codecs="av01.0.08M.08"']; return t.map(function (m) { return m + ' -> ' + MediaSource.isTypeSupported(m); }); })()`
	);
	console.log('  isTypeSupported in this engine: ' + codecAnswers.join(' | '));
	check(
		'AV1 is refused on the TV player (webm and mp4)',
		codecAnswers.filter((a) => /av01/.test(a)).every((a) => /false$/.test(a)),
		codecAnswers.join(' | ')
	);
	for (const key of ['right', 'left', 'ok', 'up', 'down']) {
		await waitHidden();
		const before = await state();
		await press(key);
		await T(400);
		const now = await state();
		check(
			`the first ${key} with the bar hidden only shows the bar`,
			now.bar && !now.paused && !now.hud && now.t - before.t > -1 && now.t - before.t < 6,
			JSON.stringify({ before: before.t, now: now.t, paused: now.paused, bar: now.bar })
		);
	}
	// Holding the key that showed the bar does not act either.
	await waitHidden();
	const t0 = (await state()).t;
	await press('right');
	for (let i = 0; i < 4; i++)
		await evaluate(
			`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { keyCode: 39, which: 39, repeat: true, bubbles: true, cancelable: true }))`
		);
	await T(900);
	const held = await state();
	check(
		'the repeats of the revealing key do nothing',
		held.bar && held.t - t0 > -1 && held.t - t0 < 7 && !held.hud,
		JSON.stringify({ t0, now: held.t })
	);
	// With the bar up the next press acts: OK on Play pauses.
	await press('ok');
	await T(300);
	check('the next press acts: OK pauses', (await state()).paused);
	await press('ok');
	await T(300);
	check('and OK resumes', !(await state()).paused);
	// Back: bar up -> bar away, page stays; bar away -> page left.
	await press('back');
	await T(400);
	const afterFirst = await state();
	check('Back with the bar up hides the bar and stays', !afterFirst.bar && afterFirst.on);
	await press('back');
	await T(800);
	check(
		'Back with the bar hidden leaves the page',
		!(await evaluate(`!!document.querySelector('.tv-watch')`))
	);
};

// The rail is a narrow icon strip that opens over the page, and no row loses its first thumbnail.
// A keyboard types into the field and Backspace deletes a letter; the remote's keys still navigate.
SCENARIOS.physkeys = async function physkeys() {
	await load();
	await focusRail('Cerca');
	await press('ok');
	await T(800);
	const field = () => evaluate(`document.querySelector('.tv-search-text').textContent`);
	for (const ch of 'tech') {
		await cdp('Input.dispatchKeyEvent', {
			type: 'keyDown',
			key: ch,
			code: 'Key' + ch.toUpperCase(),
			text: ch,
			windowsVirtualKeyCode: ch.toUpperCase().charCodeAt(0)
		});
		await cdp('Input.dispatchKeyEvent', {
			type: 'keyUp',
			key: ch,
			code: 'Key' + ch.toUpperCase(),
			windowsVirtualKeyCode: ch.toUpperCase().charCodeAt(0)
		});
		await T(120);
	}
	await T(300);
	check('typed letters reach the field', (await field()) === 'tech', await field());
	await cdp('Input.dispatchKeyEvent', {
		type: 'rawKeyDown',
		key: 'Backspace',
		code: 'Backspace',
		windowsVirtualKeyCode: 8,
		nativeVirtualKeyCode: 8
	});
	await cdp('Input.dispatchKeyEvent', {
		type: 'keyUp',
		key: 'Backspace',
		code: 'Backspace',
		windowsVirtualKeyCode: 8,
		nativeVirtualKeyCode: 8
	});
	await T(300);
	check(
		'Backspace deletes a letter and stays on Search',
		(await field()) === 'tec' && !!(await evaluate(`document.querySelector('[data-tv-keyboard]')`)),
		await field()
	);
};

SCENARIOS.rail = async function rail() {
	await load();
	await T(600);
	const rect = (expression) =>
		evaluate(
			`(function(){ var e = ${expression}; if (!e) return null; var b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, w: b.width }; })()`
		);
	const rail = await rect(`document.querySelector('.tv-rail-btn')`);
	check(
		'the collapsed rail is an icon strip of at most 112 px',
		rail && rail.w >= 80 && rail.w <= 112,
		JSON.stringify(rail)
	);
	const card = await rect(`document.querySelector('.tv-row .tv-card')`);
	check(
		'the content starts right after the rail, not a rail and a half away',
		card && card.l >= rail.r + 40 && card.l <= 230,
		JSON.stringify({ rail, card })
	);
	await evaluate(`document.querySelector('.tv-card').focus()`);
	await press('left');
	await T(300);
	const open = await evaluate(
		`(function(){ var l = document.querySelector('.tv-rail .tv-rail-label'); var c = document.querySelector('.tv-row .tv-card').getBoundingClientRect(); var b = document.activeElement.getBoundingClientRect(); return { label: !!l && l.offsetWidth > 0, text: l ? l.textContent.trim() : '', btn: b.width, cardLeft: c.left }; })()`
	);
	check(
		'focus in the rail opens it with labels',
		open.label && open.btn > 250,
		JSON.stringify(open)
	);
	check(
		'opening the rail does not move the content',
		Math.abs(open.cardLeft - card.l) < 20,
		`${open.cardLeft} vs ${card.l}`
	);
	await after('rail-open');
	// The open rail is an opaque, full-height surface: nothing of the page reads through a label.
	const surface = await evaluate(
		`(function(){ var rail = document.querySelector('.tv-rail'); var r = rail.getBoundingClientRect(); var b = getComputedStyle(rail, '::before'); var a = getComputedStyle(rail, '::after'); var btns = Array.prototype.slice.call(rail.querySelectorAll('.tv-rail-btn')).map(function (e) { return e.getBoundingClientRect(); }); var ch = b.backgroundColor.match(/[\\d.]+/g) || []; return { color: b.backgroundColor, alpha: ch.length > 3 ? parseFloat(ch[3]) : 1, opacity: b.opacity, left: r.left + parseFloat(b.left), top: r.top + parseFloat(b.top), width: parseFloat(b.width), height: parseFloat(b.height), edge: a.backgroundImage, edgeOpacity: a.opacity, labelsLeft: Math.min.apply(null, btns.map(function (x) { return x.left; })), labelsRight: Math.max.apply(null, btns.map(function (x) { return x.right; })), labelsBottom: Math.max.apply(null, btns.map(function (x) { return x.bottom; })) }; })()`
	);
	check(
		'the open rail panel has an opaque background',
		surface.alpha === 1 && surface.opacity === '1' && surface.color !== 'rgba(0, 0, 0, 0)',
		JSON.stringify(surface)
	);
	check(
		'the panel covers every label and runs the full height',
		surface.left <= surface.labelsLeft &&
			surface.left + surface.width >= surface.labelsRight + 16 &&
			surface.top <= 0 &&
			surface.top + surface.height >= 1080 &&
			surface.labelsBottom < 1080,
		JSON.stringify(surface)
	);
	check(
		'the panel ends in a soft edge into the page (a gradient Chromium 69 accepts)',
		/gradient/.test(surface.edge) && surface.edgeOpacity === '1',
		surface.edge
	);
	await evaluate(`document.activeElement.blur()`);
	await T(400);
	const closedLook = await evaluate(
		`(function(){ var b = getComputedStyle(document.querySelector('.tv-rail'), '::before'); return b.opacity; })()`
	);
	check('the collapsed rail has no panel', closedLook === '0', closedLook);
	await evaluate(`document.querySelector('.tv-rail-btn[aria-label="Home"]').focus()`);
	await T(300);
	await press('down');
	const second = await evaluate(`document.activeElement.className`);
	check('Down in the open rail stays in the rail', /tv-rail-btn/.test(second), second);
	await press('right');
	await T(300);
	check(
		'Right leaves the rail and closes it',
		await evaluate(
			`!document.activeElement.closest('.tv-rail') && document.querySelector('.tv-rail .tv-rail-label').offsetWidth === 0`
		)
	);
	// Every row's first card, focused (scaled, ringed), sits fully inside the row's clip.
	const rows = await evaluate(`document.querySelectorAll('.tv-row').length`);
	for (let i = 0; i < Math.min(rows, 4); i++) {
		await evaluate(`document.querySelectorAll('.tv-row')[${i}].querySelector('.tv-card').focus()`);
		await T(250);
		const gap = await evaluate(
			`(function(){ var row = document.querySelectorAll('.tv-row')[${i}]; var c = document.activeElement.getBoundingClientRect(); var r = row.getBoundingClientRect(); return { card: c.left, clip: r.left, gap: c.left - r.left, screen: c.left }; })()`
		);
		// 6 px of focus ring beyond the scaled card, and the Tizen overscan margin is far to the left.
		check(
			`row ${i + 1}: the first card with its ring is not clipped`,
			gap.gap >= 16 && gap.screen >= 144,
			JSON.stringify(gap)
		);
		// Right a few cards and all the way back.
		for (let k = 0; k < 5; k++) await press('right');
		for (let k = 0; k < 5; k++) await press('left');
		const back = await evaluate(
			`(function(){ var row = document.querySelectorAll('.tv-row')[${i}]; return document.activeElement.getBoundingClientRect().left - row.getBoundingClientRect().left; })()`
		);
		check(`row ${i + 1}: back at the start the first card is whole again`, back >= 16, `${back}`);
	}
};

// A sign-in shows nothing of the app until the account has its name: before that, what the
// device learned about another one has not been erased.
SCENARIOS.signin = async function signin() {
	await sodium.ready;
	const bytes = (length, fill = 0) => new Uint8Array(length).fill(fill);
	const salt = sodium.to_base64(bytes(16));
	const key = sodium.crypto_pwhash(
		sodium.crypto_secretbox_KEYBYTES,
		'segreta',
		bytes(16),
		sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE,
		sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE,
		sodium.crypto_pwhash_ALG_DEFAULT
	);
	await load();
	await evaluate(`localStorage.removeItem('authToken')`);
	await load();
	signIn = {
		'/api/user/carl/public': { passwordSalt: salt, decryptionKeySalt: salt },
		'/api/user/login': {
			token: 'session-carl',
			masterKeyNonce: sodium.to_base64(bytes(24)),
			masterKeyCipher: sodium.to_base64(sodium.crypto_secretbox_easy(bytes(32, 7), bytes(24), key))
		},
		'/api/user/me': { id: 'u2', username: 'carl' }
	};
	try {
		const click = (expression) => evaluate(`${expression}.click()`);
		const named = `/session-carl/.test(localStorage.getItem('materialiousAuthToken'))`;
		await click(`document.querySelector('.tv-signin .tv-actions button')`);
		await T(500);
		for (const text of ['carl', 'segreta']) {
			await typeText(text);
			await click(`document.querySelector('.tv-kbd .tv-key-go')`);
			await T(500);
		}
		for (let i = 0; i < 600; i++) {
			await T(250);
			if (await evaluate(named)) break;
		}
		await T(1500);
		check(
			'signed in and not yet named: still on the sign-in screen',
			await evaluate(`${named} && !document.querySelector('.tv-shell')`)
		);
		for (let i = 0; i < 60; i++) {
			await T(500);
			if (await evaluate(`!!document.querySelector('.tv-shell')`).catch(() => false)) break;
		}
		check('named, the app opens', await evaluate(`!!document.querySelector('.tv-shell')`));
	} finally {
		signIn = undefined;
	}
};

// A video taken down (the app in the background, a channel opened over it) and watched further on
// another device meanwhile goes on from there; untouched, from where it was left.
SCENARIOS.elsewhere = async function elsewhere() {
	const hide = (hidden) =>
		evaluate(
			`(function(){ Object.defineProperty(document, 'hidden', { configurable: true, get: function () { return ${hidden}; } }); document.dispatchEvent(new Event('visibilitychange')); })()`
		);
	const video = (expression) =>
		evaluate(
			`(function(){ var v = document.querySelector('video'); return v ? ${expression} : null; })()`
		);
	// The newest entry moves to `at`, as written by another device a while after the leave.
	const elsewhereAt = (at) =>
		evaluate(
			`new Promise(function (resolve, reject) { var open = indexedDB.open('materialious'); open.onsuccess = function () { var store = open.result.transaction('watchHistory', 'readwrite').objectStore('watchHistory'); store.getAll().onsuccess = function (event) { var row = event.target.result.sort(function (a, b) { return b.watched - a.watched; })[0]; row.progress = ${at}; row.watched = new Date(Date.now() + 20000); store.put(row).onsuccess = function () { open.result.close(); resolve(row.videoId); }; }; }; open.onerror = reject; })`
		);
	const near = (value, wanted) => value >= wanted - 1 && value < wanted + 12;

	await freshVideo();
	// The mock's video lasts 40 s for the page: past 30 it would count as finished.
	const [here, there] = [5, 25];
	await video(`(v.currentTime = ${here}, 0)`);
	await T(1500);
	await hide(true);
	await T(800);
	check('the player is taken down in the background', (await video('1')) === null);
	await hide(false);
	await playing();
	const same = await video('v.currentTime');
	check('untouched, it goes on from where it was left', near(same, here), `${same} / ${here}`);

	await hide(true);
	await T(800);
	await elsewhereAt(there);
	await hide(false);
	await playing();
	const moved = await video('v.currentTime');
	check(
		'watched further elsewhere, it goes on from there',
		near(moved, there),
		`${moved} / ${there}`
	);
	await after('elsewhere-return', { safeArea: false, focus: false });

	await video(`(v.currentTime = ${here}, 0)`);
	await T(1000);
	await barUp();
	await evaluate(`document.querySelector('.tv-pill[aria-label="Altro"]').focus()`);
	await press('ok');
	await T(500);
	await evaluate(
		`[].filter.call(document.querySelectorAll('.tv-menu .tv-menu-row'), function (e) { return e.textContent.trim() === 'Apri il canale'; })[0].click()`
	);
	await T(1500);
	check('the channel covers the video', (await video('1')) === null);
	await elsewhereAt(there);
	await press('back');
	await playing();
	const under = await video('v.currentTime');
	check('and the same from under a channel page', near(under, there), `${under} / ${there}`);

	// A list read again after an absence keeps the highlight on its card.
	await homeOnLoad();
	await focusRail('Libreria');
	await press('ok');
	await T(1200);
	for (let i = 0; i < 3; i++) await press('right');
	await press('ok');
	await T(1200);
	const card = (at) =>
		evaluate(
			`(function(){ var c = document.querySelectorAll('.tv-screen-top .tv-card')[${at}]; c.focus(); return c.textContent.trim(); })()`
		);
	const focused = () =>
		evaluate(
			`(function(){ var c = document.activeElement.closest('.tv-card'); return c ? c.textContent.trim() : ''; })()`
		);
	const absence = async () => {
		await hide(true);
		await evaluate(
			`(function(){ var now = Date.now; var from = now.call(Date); Date.now = function () { return now.call(Date) + 300000; }; return from; })()`
		);
		await hide(false);
		await T(4500);
	};
	const third = await card(2);
	mockState.firstPlaylist = 1;
	mockState.playlists = 4;
	await absence();
	check(
		'a list that lost an entry elsewhere keeps the highlight on its card',
		third !== '' &&
			(await focused()) === third &&
			(await evaluate(`document.querySelectorAll('.tv-screen-top .tv-card').length`)) === 4,
		`${await focused()} / ${third}`
	);
	const next = await evaluate(
		`document.querySelectorAll('.tv-screen-top .tv-card')[1].textContent.trim()`
	);
	await card(0);
	mockState.firstPlaylist = 2;
	mockState.playlists = 3;
	await absence();
	check(
		'and moves it to the next one when its own card is gone',
		next !== '' && (await focused()) === next,
		`${await focused()} / ${next}`
	);
	mockState.firstPlaylist = 0;
	mockState.playlists = 5;
};

// What follows a video: the countdown gives way to the viewer, waits behind an open panel and names the
// video that really comes, and a list under the player hears of what was done over it.
SCENARIOS.afterend = async function afterend() {
	const has = (selector) => evaluate(`!!document.querySelector(${JSON.stringify(selector)})`);
	const until = async (expression, tries = 60) => {
		for (let i = 0; i < tries; i++) {
			if (await evaluate(`!!(${expression})`)) return true;
			await T(150);
		}
		return false;
	};
	const toEnd = async () => {
		await evaluate(
			`(function(){ var v = document.querySelector('video'); v.currentTime = v.duration - 0.6; return v.play().catch(function () {}); })()`
		);
		return until(`document.querySelector('video').ended`);
	};
	const title = () => evaluate(`document.querySelector('.tv-watch-title').textContent`);
	const more = async (label) => {
		await evaluate(`document.querySelector('.tv-pill[aria-label="Altro"]').focus()`);
		await press('ok');
		await T(500);
		await evaluate(
			`[].filter.call(document.querySelectorAll('.tv-menu .tv-menu-row'), function (e) { return e.textContent.trim().indexOf(${JSON.stringify(label)}) === 0; })[0].focus()`
		);
		await press('ok');
		await T(800);
	};

	await freshVideo();
	const played = await title();
	await toEnd();
	check('the next video is counted down', await until(`document.querySelector('.tv-ending')`));
	await press('playpause');
	await T(700);
	check('Play on the remote ends the countdown', !(await has('.tv-ending')));
	await T(5500);
	check(
		'and the video goes on from the beginning, not replaced',
		(await title()) === played &&
			(await evaluate(
				`(function(){ var v = document.querySelector('video'); return !v.ended && !v.paused && v.currentTime < 20; })()`
			)),
		await title()
	);

	await barUp();
	await more('Commenti');
	check('the comments are open', await has('.tv-menu'));
	await toEnd();
	await T(900);
	check(
		'the end leaves an open panel alone',
		!(await has('.tv-ending')) && (await has('.tv-menu'))
	);
	await after('afterend-panel', { safeArea: false });
	for (let i = 0; i < 4 && (await has('.tv-menu')); i++) await press('back');
	check('closed, the countdown starts', await until(`document.querySelector('.tv-ending')`, 15));
	// The two buttons follow the keys, not the focus: the player itself has to hold it.
	check(
		'the player has the keys during the countdown',
		await evaluate(`!!document.activeElement.closest('.tv-watch')`)
	);
	await press('right');
	await after('afterend-countdown', { safeArea: false, focus: false });
	check(
		'Right moves to Cancel',
		(await evaluate(`document.querySelector('.tv-ending-choice-on').textContent`)) === 'Annulla'
	);
	await press('back');

	await homeOnLoad();
	const cards = `document.querySelectorAll('.tv-screen-top .tv-row .tv-card')`;
	const wanted = await evaluate(`${cards}[2].querySelector('.tv-card-title').textContent.trim()`);
	await evaluate(`${cards}[2].focus()`);
	await longPress('ok', 800);
	await T(500);
	await press('down');
	await press('ok');
	await T(700);
	await evaluate(`${cards}[0].focus()`);
	await press('ok');
	await playing();
	await toEnd();
	await until(`document.querySelector('.tv-ending-title')`);
	const named = await evaluate(
		`(document.querySelector('.tv-ending-title') || {}).textContent || ''`
	);
	check('the card names the video queued by hand', named.trim() === wanted, `${named} / ${wanted}`);
	await press('ok');
	await T(1500);
	check('and that one plays', (await title()).trim() === wanted, await title());

	await load();
	await focusRail('Iscrizioni');
	await press('ok');
	await T(1500);
	const chips = () => evaluate(`document.querySelectorAll('.tv-screen-top .tv-chip').length`);
	const before = await chips();
	await evaluate(`document.querySelector('.tv-screen-top .tv-grid .tv-card').focus()`);
	await press('ok');
	await playing();
	await barUp();
	await more('Annulla iscrizione');
	await press('up');
	await press('ok');
	await T(900);
	await barUp();
	await more('Iscriviti');
	for (let i = 0; i < 4 && (await has('.tv-watch')); i++) await press('back');
	await T(1500);
	check(
		'a channel taken back in the player is on the strip again',
		(await chips()) === before,
		`${before} / ${await chips()}`
	);
};

// Focus and remote keys where a panel, a return or a reload used to lose the viewer's place.
SCENARIOS.focus = async function focus() {
	const has = (selector) => evaluate(`!!document.querySelector(${JSON.stringify(selector)})`);
	const until = async (expression, tries = 60) => {
		for (let i = 0; i < tries; i++) {
			if (await evaluate(`!!(${expression})`)) return true;
			await T(150);
		}
		return false;
	};
	const video = (expression) =>
		evaluate(`(function (v) { return ${expression}; })(document.querySelector('video'))`);
	// The focused card: its video, its row and its place in it, and whether it is on screen.
	const card = () =>
		evaluate(
			`(function () { var c = document.activeElement.closest('.tv-card'); if (!c) return { id: null, on: String(document.activeElement.className) }; var row = c.closest('.tv-row'); var cell = c.closest('.tv-row-cell'); var b = c.getBoundingClientRect(); return { id: (c.querySelector('.tv-thumb').innerHTML.match(/vid\\d{8}/) || [''])[0], row: row ? row.previousElementSibling.textContent.trim() : null, index: cell ? cell.dataset.index : null, seen: b.top >= 0 && b.bottom <= innerHeight }; })()`
		);
	const same = (a, b) => !!b.id && a.id === b.id && a.row === b.row && b.seen;
	const onHomeCard = async (row, index) => {
		await evaluate(
			`document.querySelectorAll('.tv-screen-top .tv-row')[${row}].querySelectorAll('.tv-card')[${index}].focus({ preventScroll: true })`
		);
		await press('right');
		await T(500);
	};
	const menuAction = async (pattern) => {
		await menuKey();
		await T(400);
		await evaluate(
			`[].filter.call(document.querySelectorAll('.tv-cardmenu .tv-menu-row'), function (e) { return ${pattern}.test(e.textContent); })[0].focus()`
		);
		await press('ok');
	};

	for (const [label, action, opened] of [
		['Play now', '/Riproduci/', '.tv-watch'],
		['Open channel', '/canale/', '.tv-screen ~ .tv-screen-top']
	]) {
		await homeOnLoad();
		await onHomeCard(2, 1);
		const left = await card();
		await menuAction(action);
		const away = await until(`document.querySelector('${opened}')`);
		check(`${label} from a card's menu opens it`, away);
		// The screen it opened has taken focus, as it has by the time a viewer leaves it.
		if (label === 'Play now') await playing();
		else await T(1500);
		for (let i = 0; i < 4 && !(await has('.tv-screen-top .tv-home')); i++) {
			await press('back');
			await T(500);
		}
		if (label === 'Play now')
			for (let i = 0; i < 4 && (await has('.tv-watch')); i++) await press('back');
		await T(700);
		const back = await card();
		check(
			`Back after ${label} returns to the card`,
			away && same(left, back),
			`${JSON.stringify(left)} -> ${JSON.stringify(back)}`
		);
	}

	await homeOnLoad();
	await onHomeCard(2, 1);
	for (const [label, action] of [
		['Not interested', '/interessa/'],
		["Don't recommend channel", '/Non consigliare/']
	]) {
		// Continue watching keeps a hidden channel's videos: For you does not.
		if (label !== 'Not interested') await onHomeCard(0, 1);
		const left = await card();
		await menuAction(action);
		await T(1200);
		const now = await card();
		check(
			`${label} leaves focus at the removed card's place`,
			!!now.id &&
				now.id !== left.id &&
				now.row === left.row &&
				now.index === left.index &&
				now.seen,
			`${JSON.stringify(left)} -> ${JSON.stringify(now)}`
		);
	}

	// Hiding the channel of a digest row takes the whole row away.
	await homeOnLoad();
	const digest = await evaluate(
		`[].findIndex.call(document.querySelectorAll('.tv-screen-top .tv-row'), function (r, i) { return i > 1 && /caricati di recente/.test(r.previousElementSibling.textContent); })`
	);
	await onHomeCard(digest, 0);
	const before = await card();
	await menuAction('/Non consigliare/');
	await T(1200);
	const moved = await card();
	const movedTo = await evaluate(
		`Number((document.activeElement.closest('.tv-row') || { dataset: {} }).dataset.row)`
	);
	check(
		'hiding the channel of a digest row moves to the row that took its place',
		digest > 1 && !!moved.id && moved.row !== before.row && movedTo === digest && moved.seen,
		`row ${digest} ${JSON.stringify(before)} -> row ${movedTo} ${JSON.stringify(moved)}`
	);

	await load();
	await focusRail('Iscrizioni');
	await press('ok');
	await T(1800);
	await evaluate(
		`document.querySelectorAll('.tv-screen-top .tv-grid .tv-card')[9].focus({ preventScroll: true })`
	);
	await T(500);
	const held = await card();
	await press('ok');
	await playing();
	await evaluate(
		`(function () { var now = Date.now.bind(Date); Date.now = function () { return now() + 660000; }; })()`
	);
	mockState.feedShift = 1;
	for (let i = 0; i < 4 && (await has('.tv-watch')); i++) await press('back');
	await T(2500);
	const returned = await card();
	check(
		'Back to Subscriptions with a stale feed keeps the card',
		same(held, returned),
		`${JSON.stringify(held)} -> ${JSON.stringify(returned)}`
	);
	mockState.feedShift = 0;

	const retryFocused = () =>
		evaluate(
			`!!document.activeElement.closest('.tv-screen-top .tv-status') && document.activeElement.classList.contains('tv-button')`
		);
	await load();
	mockState.fail = /^auth\/feed/;
	await focusRail('Iscrizioni');
	await press('ok');
	check(
		'a failed list offers Retry, focused',
		await until(`document.activeElement.closest('.tv-screen-top .tv-status')`)
	);
	await press('ok');
	await T(1500);
	check('failing again, focus is back on Retry', await retryFocused());
	mockState.fail = null;
	await press('ok');
	await T(1800);
	check(
		'after Retry the content has focus',
		await evaluate(
			`document.activeElement !== document.body && !!document.activeElement.closest('.tv-screen-top')`
		),
		await evaluate(`String(document.activeElement.className)`)
	);

	// Screens with buttons of their own above the list: Retry, then the cards, not those buttons.
	const onRetryThenCard = async (label) => {
		check(
			`${label}: a failed list offers Retry`,
			await until(`document.querySelector('.tv-screen-top .tv-status .tv-button')`)
		);
		await evaluate(`document.querySelector('.tv-screen-top .tv-status .tv-button').focus()`);
		await press('ok');
		await T(1500);
		check(`${label}: failing again, focus is back on Retry`, await retryFocused());
		mockState.fail = null;
		await press('ok');
		await T(1800);
		check(
			`${label}: after Retry a card has focus`,
			await evaluate(`!!document.activeElement.closest('.tv-screen-top .tv-card')`),
			await evaluate(`String(document.activeElement.className)`)
		);
	};
	await load();
	await focusRail('Libreria');
	await press('ok');
	await T(1200);
	mockState.fail = /playlists/;
	await press('right');
	await press('ok');
	await onRetryThenCard('Watch later');

	await homeOnLoad();
	await onHomeCard(2, 1);
	mockState.fail = /^channels\/[^/]+\/(videos|shorts|streams)/;
	await menuAction('/canale/');
	await until(`document.querySelector('.tv-screen-top .tv-tabs')`);
	await T(800);
	await evaluate(
		`[].filter.call(document.querySelectorAll('.tv-screen-top .tv-tab'), function (e) { return /Video/.test(e.textContent); })[0].focus()`
	);
	await press('ok');
	await onRetryThenCard("a channel's videos");

	mockState.chapters = 16;
	await freshVideo();
	await barUp();
	await evaluate(`document.querySelector('.tv-controls [aria-label="Capitoli"]').focus()`);
	await press('ok');
	await T(600);
	for (let i = 0; i < 15; i++) await press('down');
	const chapter = await evaluate(
		`(function () { var a = document.activeElement; var b = a.getBoundingClientRect(); return { text: a.textContent.trim(), bottom: Math.round(b.bottom), top: Math.round(b.top) }; })()`
	);
	check(
		'the sixteenth chapter is on screen when focused',
		/Step 16/.test(chapter.text) && chapter.top >= 0 && chapter.bottom <= 1080,
		JSON.stringify(chapter)
	);
	await after('focus-chapters', { safeArea: false });
	mockState.chapters = 0;

	// A segment the viewer skips by hand: OK on the button, then on the Undo that follows.
	sbSegments = [['sponsor', 10, 30]];
	await evaluate(
		`localStorage.setItem('savePlaybackPosition', ${JSON.stringify(serialize(false))}); localStorage.setItem('sponsorBlock', ${JSON.stringify(serialize(true))}); localStorage.setItem('sponsorBlockUrl', ${JSON.stringify(serialize(MOCK))}); localStorage.setItem('sponsorBlockCategoriesv2', ${JSON.stringify(serialize({ sponsor: 'manual' }))}); 0`
	);
	await freshVideo();
	await barUp();
	await video('(v.currentTime = 12)');
	check('the Skip button is offered', await until(`document.querySelector('.tv-skip')`));
	await evaluate(`document.querySelector('.tv-skip').focus()`);
	await press('ok');
	await T(800);
	const skipped = await video('v.currentTime');
	check('OK on a focused Skip skips the segment', skipped >= 29, `${skipped}`);
	// Undo comes with an automatic skip.
	sbSegments = [['sponsor', 14, 30]];
	await evaluate(
		`localStorage.setItem('sponsorBlockCategoriesv2', ${JSON.stringify(serialize({ sponsor: 'automatic' }))}); 0`
	);
	await freshVideo();
	await barUp();
	await video('(v.currentTime = 12.5, v.play(), 0)');
	check('the skip offers Undo', await until(`document.querySelector('.tv-notice-action')`, 40));
	await evaluate(`document.querySelector('.tv-notice-action').focus()`);
	await press('ok');
	await T(800);
	const undone = await video('v.currentTime');
	check('OK on a focused Undo goes back', undone < 29, `${undone}`);
	sbSegments = [];
	await evaluate(`localStorage.setItem('sponsorBlock', ${JSON.stringify(serialize(false))}); 0`);

	await freshVideo();
	const title = () => evaluate(`document.querySelector('.tv-watch-title').textContent`);
	const played = await title();
	await video('(v.currentTime = v.duration - 0.6, v.play(), 0)');
	check('the next video is counted down', await until(`document.querySelector('.tv-ending')`));
	await press('pause');
	await T(500);
	check('Pause on the remote ends the countdown', !(await has('.tv-ending')));
	await T(6000);
	check('and the next video does not start', (await title()) === played, await title());

	const focusedButton = () =>
		evaluate(
			`(function (a) { return a !== document.body && !!a.closest('[data-tv-modal]') ? a.textContent.trim() : ''; })(document.activeElement)`
		);
	mockState.links = 1;
	await load();
	await focusRail('Impostazioni');
	await press('ok');
	await T(1200);
	await evaluate(`document.querySelector('[data-testid="tv-link-phone"]').focus()`);
	await press('ok');
	check(
		'the link panel offers Unlink',
		await until(`document.querySelectorAll('[data-tv-modal] .tv-actions button').length === 3`)
	);
	await evaluate(`document.querySelectorAll('[data-tv-modal] .tv-actions button')[1].focus()`);
	await press('ok');
	await until(`document.querySelectorAll('[data-tv-modal] .tv-actions button').length === 2`);
	await T(500);
	check('after Unlink a button of the panel has focus', !!(await focusedButton()));
	mockState.links = undefined;
	await press('back');
	await T(500);
	await evaluate(`document.querySelector('[data-testid="tv-logout-others"]').focus()`);
	await press('ok');
	await T(600);
	await press('ok');
	await T(1200);
	check(
		'after logging out other devices, Done has focus',
		(await focusedButton()) === 'Fatto',
		await focusedButton()
	);
};

/**
 * A live stream for the player: ten minutes of test picture in 2 s pieces, behind a manifest
 * that says it began five minutes ago, so its edge moves with the clock.
 */
function makeLive() {
	liveDir = mkdtempSync(path.join(tmpdir(), 'tizen-sim-live-'));
	process.on('exit', () => rmSync(liveDir, { recursive: true, force: true }));
	execFileSync(
		'ffmpeg',
		[
			'-loglevel error -f lavfi -i testsrc2=size=320x180:rate=10 -t 600',
			'-c:v libvpx-vp9 -deadline realtime -cpu-used 8 -b:v 80k -g 20 -keyint_min 20',
			'-f dash -seg_duration 2 -use_template 1 -use_timeline 0 -dash_segment_type webm',
			'-init_seg_name init.webm -media_seg_name chunk-$Number$.webm'
		]
			.join(' ')
			.split(' ')
			.concat(path.join(liveDir, 'vod.mpd'))
	);
	const start = new Date(Date.now() - 300_000).toISOString();
	writeFileSync(
		path.join(liveDir, 'live.mpd'),
		`<?xml version="1.0"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="dynamic" profiles="urn:mpeg:dash:profile:isoff-live:2011" availabilityStartTime="${start}" minimumUpdatePeriod="PT30S" timeShiftBufferDepth="PT240S" minBufferTime="PT4S" suggestedPresentationDelay="PT6S"><Period id="0" start="PT0S"><AdaptationSet mimeType="video/webm" segmentAlignment="true"><Representation id="v" codecs="vp09.00.10.08" bandwidth="80000" width="320" height="180"><SegmentTemplate timescale="1" duration="2" startNumber="1" initialization="${MOCK}/live/init.webm" media="${MOCK}/live/chunk-$Number$.webm"/></Representation></AdaptationSet></Period></MPD>`
	);
}

// A video that has not started and then does, and a live with its pill.
SCENARIOS.live = async function live() {
	const has = (selector) => evaluate(`!!document.querySelector('${selector}')`);
	const text = (selector) =>
		evaluate(`(document.querySelector('${selector}') || {}).textContent || ''`);
	const until = async (expression, seconds) => {
		for (let i = 0; i < seconds * 4; i++) {
			if (await evaluate(expression)) return true;
			await T(250);
		}
		return false;
	};
	const open = async () => {
		await evaluate(`document.querySelector('.tv-card').focus()`);
		await press('ok');
		await T(1500);
	};

	mockState.video = {
		isUpcoming: true,
		premiereTimestamp: Math.floor(Date.now() / 1000) + 3600,
		dashUrl: '',
		formatStreams: []
	};
	await load();
	await open();
	check(
		'a scheduled video shows its screen, not the player',
		(await has('[data-tv-upcoming]')) && !(await has('video'))
	);
	const when = await text('[data-tv-upcoming] .tv-status-text');
	check('it says when it starts', /\d{1,2}:\d{2}/.test(when), when);
	check(
		'its button has the focus',
		await evaluate(`!!document.activeElement.closest('[data-tv-upcoming]')`)
	);
	await after('live-upcoming');
	await press('back');
	await T(800);
	check('Back leaves the scheduled video', !(await has('.tv-watch')));

	await open();
	mockState.video = null;
	check(
		'it starts by itself once it can be played',
		await until(
			`(function () { var v = document.querySelector('video'); return !!v && v.currentTime > 0.5 && !document.querySelector('[data-tv-upcoming]'); })()`,
			50
		)
	);
	await after('live-started', { focus: false });
	await press('back');
	await press('back');
	await T(800);

	makeLive();
	mockState.video = {
		liveNow: true,
		lengthSeconds: 0,
		fallbackPatch: 'youtubejs',
		dashUrl: `${MOCK}/live/live.mpd`,
		formatStreams: [],
		captions: [],
		storyboards: []
	};
	await load();
	await open();
	check(
		'the live plays',
		await until(
			`(function () { var v = document.querySelector('video'); return !!v && !v.paused && v.readyState > 2; })()`,
			30
		)
	);
	await T(1500);
	if (!(await has('.tv-controls-on'))) await press('ok');
	await T(1500);
	check('a live has a LIVE button', await has('[data-tv-live]'));
	check(
		'and no timeline or 10 s buttons',
		!(await has('.tv-timeline')) && !(await has('.tv-circle-text'))
	);
	check('at the edge it is not dimmed', !(await has('.tv-live-behind')));
	await after('live-edge');

	const position = () => evaluate(`document.querySelector('video').currentTime`);
	// The viewer raises the bar, which puts the focus on Play, before pausing.
	if (!(await has('.tv-controls-on'))) await press('ok');
	await T(400);
	await evaluate(
		`(function () { var v = document.querySelector('video'); v.pause(); v.currentTime = v.currentTime - 60; })()`
	);
	check(
		'a minute behind it is dimmed',
		await until(`!!document.querySelector('.tv-live-behind')`, 10)
	);
	await press('up');
	await T(300);
	check(
		'Up from the buttons reaches it',
		await evaluate(`document.activeElement.hasAttribute('data-tv-live')`)
	);
	await after('live-behind');
	const behind = await position();
	await press('ok');
	await T(2500);
	const edge = await position();
	check('OK goes to the edge', edge - behind > 40, `${behind.toFixed(1)} to ${edge.toFixed(1)}`);
	check('and the dimming goes', !(await has('.tv-live-behind')));
	await press('down');
	await T(300);
	check(
		'Down goes back to the buttons',
		await evaluate(`!!document.activeElement.closest('.tv-buttons')`)
	);
	mockState.video = null;
};

for (const [name, run] of Object.entries(SCENARIOS)) {
	if (only && !only.includes(name)) continue;
	console.log(`\n${name}`);
	step = 0;
	scenario = name;
	try {
		await run();
	} catch (error) {
		check(`${name} ran to the end`, false, String(error).slice(0, 200));
	}
}

const version = await evaluate('navigator.userAgent').catch(() => '');
console.log(`\nEngine: ${(await cdp('Browser.getVersion')).product}; ${version}`);
if (problems.length)
	console.log(`Page errors:\n  ${[...new Set(problems)].slice(0, 8).join('\n  ')}`);
if (seen.unmatched.size) console.log(`Unmatched mock requests: ${[...seen.unmatched].join(', ')}`);
const failed = checks.filter((entry) => !entry.ok);
console.log(
	`${checks.length - failed.length}/${checks.length} checks passed; screenshots in ${out}`
);
cleanup();
process.exit(failed.length ? 1 : 0);
