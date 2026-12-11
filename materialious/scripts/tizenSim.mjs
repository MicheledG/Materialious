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
// The TV's own font (SamsungOne) is not available: every sans-serif family the
// stylesheet names is mapped to DejaVu Sans, which is wider than Roboto, so text
// that fits here has slack on the TV.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { serialize } from '@macfja/serializer';
const mockPort = Number(process.env.TV_MOCK_PORT ?? 38099);
process.env.TV_MOCK_PORT = String(mockPort);
const { BAKED, CORS, HOSTS, MOCK, TIZEN_UA, answer, avatarSvg, thumbSvg } =
	await import('./tvMock.mjs');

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

const seen = { unmatched: new Set(), videos: [], searches: [] };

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
	if (p.startsWith('/vi/'))
		return { status: 200, type: 'image/svg+xml', body: thumbSvg(p.split('/')[2]) };
	if (p.startsWith('/ggpht/'))
		return { status: 200, type: 'image/svg+xml', body: avatarSvg(p.split('/')[2]) };
	if (p.startsWith('/api/user/keyValue') || p === '/api/user/history')
		return { status: 404, type: 'application/json', body: '{}' };
	const reply = answer(method, p, parsed, seen);
	return { status: reply.status, type: 'application/json', body: JSON.stringify(reply.body) };
}

const server = createServer((request, response) => {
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
				`<match target="pattern"><test name="family" qual="any"><string>${name}</string></test><edit name="family" mode="assign" binding="strong"><string>DejaVu Sans</string></edit></match>`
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
		const raw =
			`HTTP/1.1 ${reply.status} X\r\n` +
			Object.entries(headers)
				.map(([k, v]) => `${k}: ${v}`)
				.join('\r\n') +
			`\r\n\r\n${reply.body}`;
		cdp('Network.continueInterceptedRequest', {
			interceptionId,
			rawResponse: Buffer.from(raw).toString('base64')
		}).catch(() => {});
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
	author: ['Cucina di Marta', 'Piccoli Scienziati', 'Rotaie'][i % 3],
	authorId: ['UC_anna', 'UC_news', 'UC_music'][i % 3],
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
await cdp('Page.addScriptToEvaluateOnNewDocument', {
	source: `${seedHistory}\nif (!sessionStorage.getItem('seeded')) { var d = ${JSON.stringify(storage)}; for (var k in d) localStorage.setItem(k, d[k]); sessionStorage.setItem('seeded', '1'); }`
});

// -------------------------------------------------------------------- input

const KEYS = {
	up: ['ArrowUp', 'ArrowUp', 38],
	down: ['ArrowDown', 'ArrowDown', 40],
	left: ['ArrowLeft', 'ArrowLeft', 37],
	right: ['ArrowRight', 'ArrowRight', 39],
	ok: ['Enter', 'Enter', 13],
	back: ['XF86Back', 'XF86Back', 10009]
};

async function press(name) {
	const [key, code, keyCode] = KEYS[name];
	const event = { key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode };
	await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...event });
	await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
	await T(260);
}

// ---------------------------------------------------------------- the checks

// Run in the page: the focused element's place and every text box on screen.
const MEASURE = `(function () {
	var W = window.innerWidth, H = window.innerHeight;
	function rect(el) { var b = el.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; }
	function clip(el) {
		var b = el.getBoundingClientRect(), l = b.left, t = b.top, r = b.right, bo = b.bottom;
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
	var active = document.activeElement;
	var focus = null;
	if (active && active !== document.body) {
		// The scale a focused control grows by is part of what has to be visible.
		focus = { box: rect(active), visible: clip(active), cls: String(active.className).slice(0, 40), text: (active.getAttribute('aria-label') || active.textContent || '').trim().slice(0, 40) };
	}
	var top = document.querySelector('.tv-screen-top') || document.querySelector('.tv-root');
	var texts = [];
	var nodes = top.querySelectorAll('.tv-card-title,.tv-card-meta,.tv-row-title,.tv-page-title,.tv-hero-title,.tv-hero-channel,.tv-hero-meta,.tv-setting,.tv-suggest-row');
	for (var i = 0; i < nodes.length; i++) {
		var visible = clip(nodes[i]);
		if (!visible) continue;
		// Text that is cut off inside its own box: the clamp failed or the box is too small.
		var cut = nodes[i].scrollHeight - nodes[i].clientHeight > 2 && !/line-clamp/.test(getComputedStyle(nodes[i]).webkitLineClamp) ? nodes[i].scrollHeight - nodes[i].clientHeight : 0;
		texts.push({ cls: String(nodes[i].className).slice(0, 30), text: nodes[i].textContent.trim().slice(0, 30), visible: visible, cut: cut });
	}
	var home = document.querySelector('.tv-home-body');
	return { W: W, H: H, focus: focus, texts: texts, ratio: window.devicePixelRatio, family: getComputedStyle(document.querySelector('.tv-root')).fontFamily };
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
async function after(label, { safeArea = true } = {}) {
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
	} else {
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

// ---------------------------------------------------------------- scenarios

const SCENARIOS = {
	async home() {
		await load();
		const first = await after('home');
		check(
			'the page is 1920x1080 at a device pixel ratio of 1',
			first.W === 1920 && first.H === 1080 && first.ratio === 1,
			`${first.W}x${first.H} @${first.ratio}`
		);
		const hero = await evaluate(
			`(function(){ var b = document.querySelector('.tv-hero').getBoundingClientRect(); return b.height; })()`
		);
		check('the hero is 35-40% of the screen height', hero >= 378 && hero <= 432, `${hero}px`);
		const room = await evaluate(`(function(){ var t = document.querySelectorAll('.tv-row-title'); var th = document.querySelectorAll('.tv-row')[1].querySelector('.tv-thumb').getBoundingClientRect();
			var first = document.querySelector('.tv-row').getBoundingClientRect();
			return { firstRowBottom: first.bottom, heading2: t[1].getBoundingClientRect().top, thumb2Bottom: th.bottom }; })()`);
		check('a whole row, the next heading and its thumbnails fit on the first screen', room.firstRowBottom <= 1080 && room.thumb2Bottom <= 1080, JSON.stringify(room));
		for (let i = 0; i < 9; i++) {
			await press('right');
			await after(`home-right-${i + 1}`);
		}
		await press('down');
		const second = await after('home-row-2');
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
		const back = await after('home-row-1-again');
		const heroTop = await evaluate(
			`document.querySelector('.tv-hero').getBoundingClientRect().top`
		);
		check('the hero is back once focus is on the first row', Math.abs(heroTop) < 2, `${heroTop}`);
		for (let i = 0; i < 4; i++) await press('left');
		await after('home-left-edge');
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
		await focusRail('Playlist');
		await press('ok');
		await T(1200);
		await after('playlists');
		await press('ok');
		await T(1200);
		await after('playlist');
		await press('back');
		await press('back');
		await focusRail('Cronologia');
		await press('ok');
		await T(1000);
		await evaluate(`document.querySelector('.tv-rail-btn[aria-label="Cronologia"]').focus()`);
		await after('history', { safeArea: false });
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
	}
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
