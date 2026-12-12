// Two browsers against one real backend: a TV (1920x1080, the TV interface) and phones
// (390 px, the new interface). A phone pairs with the TV, casts a mocked video and drives it.
//
//   npm run test:e2e:remote
//
// Starts `vite dev` with the node backend (SQLite in a temp dir, own sign-in), registers
// accounts over HTTP, and mocks every Invidious call: nothing leaves the machine. Needs
// ffmpeg (a short VP9 clip), `playwright-core` (PLAYWRIGHT_CORE, default /tmp/pw) and a
// Chromium (PLAYWRIGHT_CHROMIUM, default the playwright cache).
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { serialize } = await import('@macfja/serializer');
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? '/tmp/pw/node_modules/playwright-core');
const { BACKEND_CONFIG, CORS, MOCK, TIZEN_UA, answer, avatarSvg, thumbSvg, videos } = await import('../scripts/tvMock.mjs');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PHONE_UA =
	'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
const PASSWORD_HASH = 'a'.repeat(64);
const VIDEO = 'vid00000003';
const SECOND_VIDEO = 'vid00000004';

let server;
let base;
let browser;
let workdir;
let clip;
const T = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check, what, timeout = 15000, interval = 150) {
	const end = Date.now() + timeout;
	let last;
	while (Date.now() < end) {
		try {
			last = await check();
			if (last) return last;
		} catch (error) {
			last = error;
		}
		await T(interval);
	}
	throw new Error(`timed out waiting for ${what}${last instanceof Error ? `: ${last.message}` : ''}`);
}

function freePort() {
	return new Promise((resolve, reject) => {
		const probe = net.createServer();
		probe.listen(0, '127.0.0.1', () => {
			const { port } = probe.address();
			probe.close(() => resolve(port));
		});
		probe.on('error', reject);
	});
}

function makeClip(dir) {
	const file = path.join(dir, 'clip.webm');
	execFileSync(
		'ffmpeg',
		[
			...['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=24:duration=90'],
			...['-f', 'lavfi', '-i', 'sine=frequency=330:duration=90', '-c:v', 'libvpx-vp9', '-b:v', '150k'],
			...['-deadline', 'realtime', '-cpu-used', '8', '-c:a', 'libopus', '-b:a', '32k', file]
		],
		{ stdio: 'inherit' }
	);
	// The mocked instance's own manifest: one DASH file the player streams with ranges.
	const dash = path.join(dir, 'dash');
	mkdirSync(dash, { recursive: true });
	execFileSync(
		'ffmpeg',
		[
			...['-loglevel', 'error', '-y', '-i', file, '-c', 'copy', '-f', 'dash', '-single_file', '1'],
			...['-dash_segment_type', 'webm', '-seg_duration', '4', '-adaptation_sets', 'id=0,streams=v id=1,streams=a'],
			'manifest.mpd'
		],
		{ cwd: dash }
	);
	return file;
}

function serveFile(route, request, file, type) {
	const data = readFileSync(file);
	const range = /bytes=(\d+)-(\d*)/.exec(request.headers().range ?? '');
	if (!range) return route.fulfill({ status: 200, contentType: type, headers: { ...CORS, 'accept-ranges': 'bytes' }, body: data });
	const start = Number(range[1]);
	const end = range[2] ? Number(range[2]) : data.length - 1;
	return route.fulfill({
		status: 206,
		contentType: type,
		headers: { ...CORS, 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${data.length}` },
		body: data.subarray(start, end + 1)
	});
}

async function startServer() {
	// A server already running with the environment below can be reused while iterating.
	if (process.env.REMOTE_E2E_BASE) {
		base = process.env.REMOTE_E2E_BASE;
		return;
	}
	const port = await freePort();
	base = `http://127.0.0.1:${port}`;
	server = spawn(
		process.execPath,
		[path.join(root, 'node_modules/vite/bin/vite.js'), 'dev', '--host', '127.0.0.1', '--port', String(port), '--strictPort'],
		{
			cwd: root,
			env: {
				...process.env,
				PUBLIC_BUILD_WITH_BACKEND: 'true',
				PUBLIC_INTERNAL_AUTH: 'true',
				PUBLIC_REGISTRATION_ALLOWED: 'true',
				PUBLIC_CAPTCHA_DISABLED: 'true',
				PUBLIC_REQUIRE_AUTH: 'true',
				RATE_LIMIT_DISABLED: 'true',
				COOKIE_SECRET: 'e2e-cookie-secret-0123456789abcdef',
				DATABASE_CONNECTION_URI: `sqlite://${path.join(workdir, 'e2e.db')}`,
				ORIGIN: base
			},
			stdio: ['ignore', 'pipe', 'pipe']
		}
	);
	server.stdout.on('data', () => {});
	server.stderr.on('data', () => {});
	await until(async () => (await fetch(`${base}/api/config`)).ok, 'the server', 90000);
}

const run = Math.random().toString(36).slice(2, 7);
async function account(name) {
	const username = `${name}${run}`;
	const create = {
		username,
		password: { hash: PASSWORD_HASH, salt: 'b'.repeat(22) },
		decryptionKeySalt: 'c'.repeat(22),
		masterKey: { cipher: 'd'.repeat(43), nonce: 'e'.repeat(16) },
		captchaPayload: null
	};
	const post = (route, body) =>
		fetch(`${base}${route}`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		});
	const created = await post('/api/user/create', create);
	assert.equal(created.status, 200, 'registration');
	const login = await post('/api/user/login', { username, passwordHash: PASSWORD_HASH, captchaPayload: null });
	assert.equal(login.status, 200, 'login');
	return (await login.json()).token;
}

function seed(token, extra = {}) {
	return {
		materialiousBackendUrl: serialize(base),
		rawMasterKey: serialize('bW9jay1tYXN0ZXIta2V5'),
		materialiousAuthToken: serialize(token),
		invidiousInstance: serialize(MOCK),
		backendInUse: serialize('ivg'),
		authToken: serialize({ username: 'anna', token: 'mock-token', instance: MOCK }),
		searchSuggestions: serialize(false),
		youTubeJsAlways: serialize(false),
		sponsorBlock: serialize(false),
		autoplayNextByDefault: serialize(false),
		...extra
	};
}

const SHOTS = process.env.REMOTE_E2E_SHOTS;
async function shot(page, name) {
	if (SHOTS) {
		mkdirSync(SHOTS, { recursive: true });
		await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
	}
}

async function device(token, { tv, old = false }) {
	const context = await browser.newContext(
		tv
			? { viewport: { width: 1920, height: 1080 }, userAgent: TIZEN_UA, locale: 'en-US' }
			: old
				? { viewport: { width: 1280, height: 800 }, locale: 'en-US' }
				: { viewport: { width: 390, height: 844 }, userAgent: PHONE_UA, locale: 'en-US', isMobile: true, hasTouch: true }
	);
	await context.addCookies([{ name: 'userid', value: token, url: base }]);
	await context.route('**/*', async (route) => {
		const request = route.request();
		const url = request.url();
		// Playback on a real backend goes through YouTube.js. The page is told this backend is a
		// plain one, so the Invidious mock plays the video; every other call reaches the real relay.
		if (url === `${base}/api/config`) {
			return route.fulfill({
				contentType: 'application/json',
				body: JSON.stringify({ ...BACKEND_CONFIG, internalAuth: true, requireAuth: false, version: '1.0.0', backend: 'materialious' })
			});
		}
		// The video's manifest lives on the owner's instance: served from the clip, never fetched.
		if (decodeURIComponent(url).includes('yt.miro.micheledg.it/api/manifest/dash/')) {
			const mpd = readFileSync(path.join(workdir, 'dash/manifest.mpd'), 'utf8').replace(
				/<BaseURL>([^<]+)<\/BaseURL>/g,
				`<BaseURL>${MOCK}/media/dash/$1</BaseURL>`
			);
			return route.fulfill({ contentType: 'application/dash+xml', headers: CORS, body: mpd });
		}
		if (url.startsWith(base) && !url.includes('mock.invidious')) return route.continue();
		if (/^(data|blob):/.test(url)) return route.continue();
		if (!url.includes('mock.invidious')) return route.abort();
		if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
		const tail = url.slice(url.indexOf('mock.invidious') + 'mock.invidious'.length);
		let parsed = new URL(`http://x${tail.startsWith('/') ? tail : '/' + tail}`);
		if (parsed.pathname.startsWith('/api/proxy/')) {
			const inner = new URL(decodeURIComponent(parsed.pathname.slice('/api/proxy/'.length)));
			parsed = new URL(`http://x${inner.pathname}${inner.search}`);
		}
		const decoded = decodeURIComponent(parsed.pathname).replace(/^\/+/, '/');
		const p = decoded.split('?')[0];
		if (decoded.includes('?')) parsed = new URL(`http://x${decoded}`);
		const json = (body, status = 200) =>
			route.fulfill({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });
		if (p.startsWith('/vi/')) return route.fulfill({ contentType: 'image/svg+xml', headers: CORS, body: thumbSvg(p.split('/')[2]) });
		if (p.startsWith('/ggpht/')) return route.fulfill({ contentType: 'image/svg+xml', headers: CORS, body: avatarSvg(p.split('/')[2]) });
		if (p.startsWith('/media/dash/')) return serveFile(route, request, path.join(workdir, 'dash', path.basename(p)), 'video/webm');
		if (p.startsWith('/media/')) {
			const data = readFileSync(clip);
			const range = /bytes=(\d+)-(\d*)/.exec(request.headers().range ?? '');
			if (!range) return route.fulfill({ status: 200, contentType: 'video/webm', headers: { ...CORS, 'accept-ranges': 'bytes' }, body: data });
			const start = Number(range[1]);
			const end = range[2] ? Number(range[2]) : data.length - 1;
			return route.fulfill({
				status: 206,
				contentType: 'video/webm',
				headers: { ...CORS, 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${data.length}` },
				body: data.subarray(start, end + 1)
			});
		}
		if (/\/api\/v1\/captions\//.test(p)) {
			return route.fulfill({
				contentType: 'text/vtt',
				headers: CORS,
				body: 'WEBVTT\n\n00:00:00.000 --> 00:01:00.000\nSo today we are going to make\na really simple risotto\n'
			});
		}
		if (process.env.REMOTE_E2E_VERBOSE && (process.env.REMOTE_E2E_VERBOSE === '3' || p.includes('/auth/'))) console.log('  [mock]', request.method(), p);
		if (p === '/api/v1/auth/feed') return json({ notifications: [], videos: videos(12, 3) });
		if (p.startsWith('/api/v1/auth/')) return json([]);
		const reply = answer(request.method(), p, parsed, { blocked: new Set(), unmatched: new Set(), videos: [], searches: [], problems: [] });
		if (process.env.REMOTE_E2E_VERBOSE === '3' && p.includes('/videos/')) console.log('  [mock reply]', reply.status, JSON.stringify(reply.body).slice(0, 160));
		return json(reply.body, reply.status);
	});
	await context.addInitScript(
		([entries, newInterface]) => {
			if (sessionStorage.getItem('seeded')) return;
			sessionStorage.setItem('seeded', '1');
			for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
			if (newInterface) sessionStorage.setItem('newUiChosen', 'true');
		},
		[seed(token, { newInterface: serialize(!tv && !old) }), !tv && !old]
	);
	const page = await context.newPage();
	page.on('pageerror', (error) => console.log('  [pageerror]', error.message.slice(0, 200)));
	if (process.env.REMOTE_E2E_VERBOSE) {
		const label = tv ? 'tv' : 'phone';
		page.on('console', (message) => (message.type() === 'error' || message.type() === 'warning' || process.env.REMOTE_E2E_VERBOSE === '3') && console.log(`  [${label} console]`, message.text().slice(0, 240)));
		page.on('response', (r) => r.status() >= 400 && console.log(`  [${label} ${r.status()}]`, r.url().slice(0, 140)));
		if (process.env.REMOTE_E2E_VERBOSE === '2') page.on('request', (r) => /api\//.test(r.url()) && console.log(`  [${label} req]`, r.method(), r.url().slice(0, 150)));
		page.on('requestfailed', (request) => console.log(`  [${label} failed]`, request.url().slice(0, 120)));
	}
	return { context, page };
}


// ---- the native app on a device (REMOTE_DEVICE_SERIAL), driven through adb and uiautomator
const DEVICE = process.env.REMOTE_DEVICE_SERIAL;
const ADB = process.env.ADB ?? path.join(homedir(), 'Android/Sdk/platform-tools/adb');
const APP = 'it.micheledg.materialious.debug';
const adb = (...args) => execFileSync(ADB, ['-s', DEVICE, ...args], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 45000 });

function screenNodes() {
	// A dump that fails (the app is mid-animation) leaves the previous file behind: remove it first.
	adb('shell', 'rm', '-f', '/sdcard/u.xml');
	adb('shell', 'uiautomator', 'dump', '/sdcard/u.xml');
	const xml = adb('exec-out', 'cat', '/sdcard/u.xml');
	if (!xml.includes('<hierarchy')) throw new Error('no UI dump');
	return [...xml.matchAll(/<node [^>]*>/g)].map(([node]) => {
		const attr = (name) => (new RegExp(` ${name}="([^"]*)"`).exec(node) ?? [])[1] ?? '';
		const [x1, y1, x2, y2] = (attr('bounds').match(/\d+/g) ?? []).map(Number);
		return { text: attr('text'), desc: attr('content-desc'), x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
	});
}

// A device under load shows the system's "isn't responding" box; the test waits as the box offers.
const findNode = (pattern) => {
	const nodes = screenNodes();
	const stuck = nodes.find((node) => /isn't responding/.test(node.text));
	if (stuck) {
		const wait = nodes.find((node) => node.text === 'Wait');
		if (wait) adb('shell', 'input', 'tap', String(Math.round(wait.x)), String(Math.round(wait.y)));
	}
	return nodes.find((node) => pattern.test(node.text) || pattern.test(node.desc));
};

async function tapNode(pattern, what, timeout = 90000) {
	const node = await until(() => findNode(pattern), what, timeout, 6000).catch((error) => {
		// What the screen showed, for whoever reads the failure.
		if (process.env.REMOTE_E2E_VERBOSE) console.log('  [screen]', JSON.stringify(screenNodes().filter((n) => n.text || n.desc).map((n) => n.text || n.desc)));
		throw error;
	});
	adb('shell', 'input', 'tap', String(Math.round(node.x)), String(Math.round(node.y)));
}

const clock = (text) => {
	const parts = text.trim().split(':').map(Number);
	return parts.reduce((total, part) => total * 60 + part, 0);
};

describe('phone as remote', () => {
	let tvToken;
	let phoneToken;
	let tv;

	before(async () => {
		workdir = mkdtempSync(path.join(tmpdir(), 'materialious-remote-e2e-'));
		clip = makeClip(workdir);
		await startServer();
		const names = readdirSync(path.join(homedir(), '.cache/ms-playwright')).filter((n) => n.startsWith('chromium-'));
		browser = await chromium.launch({
			executablePath:
				process.env.PLAYWRIGHT_CHROMIUM ??
				path.join(homedir(), '.cache/ms-playwright', names.sort().at(-1), 'chrome-linux64/chrome'),
			args: ['--autoplay-policy=no-user-gesture-required']
		});
		tvToken = await account('tvowner');
		phoneToken = await account('guestphone');

		tv = await device(tvToken, { tv: true });
		await tv.page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
		await tv.page.waitForSelector('.tv-root', { timeout: 30000 });
	});

	after(async () => {
		await browser?.close();
		server?.kill('SIGTERM');
		if (workdir) rmSync(workdir, { recursive: true, force: true });
	});

	it('refuses another account until the TV shows a code, then pairs once', async () => {
		// The TV registers itself with the relay as soon as it is signed in.
		await until(async () => {
			const response = await fetch(`${base}/api/user/remote/receivers`, { headers: { Authorization: `Bearer ${tvToken}` } });
			return (await response.json()).receivers.length === 1;
		}, 'the TV to register');
		const others = await fetch(`${base}/api/user/remote/receivers`, { headers: { Authorization: `Bearer ${phoneToken}` } });
		assert.deepEqual((await others.json()).receivers, []);
		const noSession = await fetch(`${base}/api/user/remote/receivers`);
		assert.equal(noSession.status, 401);

		await tv.page.getByRole('button', { name: 'Settings' }).click();
		await tv.page.getByTestId('tv-link-phone').click();
		await tv.page.getByTestId('tv-link-code').waitFor({ timeout: 10000 }).catch(async (error) => {
			await shot(tv.page, 'tv-link-failed');
			throw error;
		});
		const code = (await tv.page.getByTestId('tv-link-code').textContent()).trim();
		assert.match(code, /^[0-9A-Z]{4}-[0-9A-Z]{4}$/);

		const phone = await device(phoneToken, { tv: false });
		await phone.page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
		await T(4000);
		await shot(phone.page, 'phone-home');
		if (process.env.REMOTE_E2E_VERBOSE) console.log('  [phone]', phone.page.url(), (await phone.page.locator('body').innerText()).slice(0, 300).replace(/\n/g, ' | '));
		// On a phone the tools live under "You".
		await phone.page.getByRole('button', { name: 'You' }).click();
		await phone.page.getByRole('menuitem', { name: 'TV' }).click();
		await phone.page.getByTestId('remote-sheet').waitFor();
		await phone.page.getByTestId('remote-code').fill('WRONG123');
		await phone.page.getByTestId('remote-link').click();
		await phone.page.getByRole('alert').waitFor();
		await phone.page.getByTestId('remote-code').fill(code.toLowerCase());
		await phone.page.getByTestId('remote-link').click();
		await phone.page.getByTestId('remote-disconnect').waitFor();
		// The TV tells who connected, for a moment.
		await tv.page.getByText('Connected: Phone').waitFor({ timeout: 8000 });
		await T(600);
		await shot(phone.page, 'phone-sheet');
		assert.match(await phone.page.getByTestId('remote-sheet').innerText(), /Samsung TV/);

		// Single use: the same code does not link a third account.
		const third = await account('thirdparty');
		const reuse = await fetch(`${base}/api/user/remote/pair`, {
			method: 'POST',
			headers: { Authorization: `Bearer ${third}`, 'content-type': 'application/json' },
			body: JSON.stringify({ code })
		});
		assert.equal(reuse.status, 404);

		globalThis.__phone = phone;
	});

	it('offers the remote in the old interface too', async () => {
		const desktop = await device(phoneToken, { tv: false, old: true });
		try {
			await desktop.page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
			await desktop.page.getByTestId('old-remote').click({ timeout: 30000 });
			await desktop.page.getByTestId('old-remote-dialog').waitFor();
			await desktop.page.getByTestId('old-remote-receiver').getByText('Samsung TV').waitFor();
		} finally {
			await desktop.context.close();
		}
	});

	it('casts a video from the phone and controls it', async () => {
		const { page: phone } = globalThis.__phone;
		await phone.keyboard.press('Escape');
		await phone.goto(`${base}/watch/${VIDEO}`, { waitUntil: 'domcontentloaded' });
		await phone.getByTestId('remote-bar').waitFor();
		await phone.getByTestId('play-on-tv').waitFor({ timeout: 20000 }).catch(async (error) => {
			await shot(phone, 'phone-watch-failed');
			throw error;
		});
		await phone.getByTestId('play-on-tv').click();

		const video = tv.page.locator('.tv-watch video');
		await video.waitFor({ timeout: 30000 });
		await until(() => video.evaluate((element) => !element.paused && element.currentTime > 0.3), 'the TV to play').catch(async (error) => {
			await shot(tv.page, 'tv-not-playing');
			if (process.env.REMOTE_E2E_VERBOSE) console.log('  [tv video]', await video.evaluate((e) => JSON.stringify({ paused: e.paused, t: e.currentTime, rs: e.readyState, ns: e.networkState, err: e.error && e.error.message, src: e.currentSrc.slice(0, 80) })));
			throw error;
		});

		await phone.getByTestId('remote-bar').click();
		const sheet = phone.getByTestId('remote-sheet');
		await sheet.waitFor();
		await until(async () => (await sheet.getByTestId('remote-title').textContent()).trim().length > 0, 'the title');
		await until(async () => clock(await sheet.getByTestId('remote-position').textContent()) >= 1, 'the position to move');

		// Pause and play.
		await sheet.getByTestId('remote-toggle').click();
		await until(() => video.evaluate((element) => element.paused), 'the TV to pause');
		await sheet.getByTestId('remote-toggle').click();
		await until(() => video.evaluate((element) => !element.paused), 'the TV to play again');

		// Seek by +10 and by the bar.
		const before = await video.evaluate((element) => element.currentTime);
		await sheet.getByRole('button', { name: 'Forward 10 seconds' }).click();
		await until(() => video.evaluate((element, from) => element.currentTime >= from + 9, before), 'the TV to jump ahead');
		await sheet.getByTestId('remote-seek').getByRole('slider').focus();
		await phone.keyboard.press('Home');
		await until(() => video.evaluate((element) => element.currentTime < 5), 'the TV to seek back to the start');

		// Volume and mute.
		await sheet.getByRole('button', { name: 'Mute' }).click();
		await until(() => video.evaluate((element) => element.muted), 'the TV to mute');
		await sheet.getByRole('button', { name: 'Unmute' }).click();
		await sheet.getByTestId('remote-volume').getByRole('slider').focus();
		await phone.keyboard.press('Home');
		await until(() => video.evaluate((element) => element.volume < 0.05), 'the TV volume to drop');

		// Captions: off, then a track, as the TV's caption layer shows them.
		const line = tv.page.getByText('a really simple risotto');
		await sheet.getByRole('button', { name: 'Captions' }).click();
		await phone.getByRole('menuitemradio', { name: 'Off' }).click();
		await until(async () => !(await line.first().isVisible().catch(() => false)), 'the captions to go off on the TV');
		await T(500);
		await sheet.getByRole('button', { name: 'Captions' }).click();
		await phone.getByRole('menuitemradio', { name: 'English' }).click({ timeout: 8000, force: true }).catch(async (error) => {
			await shot(phone, 'phone-captions-failed');
			throw error;
		});
		await until(async () => await line.first().isVisible().catch(() => false), 'the captions to show on the TV');
	});

	it('queues a video and plays it next from the phone', async () => {
		const { page: phone } = globalThis.__phone;
		const sheet = phone.getByTestId('remote-sheet');
		// The queue goes through the same command the video menu sends.
		const response = await fetch(`${base}/api/user/remote/receivers`, { headers: { Authorization: `Bearer ${phoneToken}` } });
		const [receiver] = (await response.json()).receivers;
		const queued = await fetch(`${base}/api/user/remote/session/${receiver.id}/command?from=test`, {
			method: 'POST',
			headers: { Authorization: `Bearer ${phoneToken}`, 'content-type': 'application/json' },
			body: JSON.stringify({ type: 'queueAdd', item: { videoId: SECOND_VIDEO, title: 'Second in the queue' } })
		});
		assert.equal(queued.status, 202);
		await until(async () => /Second in the queue/.test(await sheet.getByTestId('remote-queue').innerText()), 'the queue on the phone');
		await sheet.getByRole('button', { name: /Play this/ }).click();
		await until(async () => /Pasta|Gran|Perche|treno|Vespa|fisica|titolo|lievito/.test(await sheet.getByTestId('remote-title').textContent()), 'the next video');
		await sheet.getByTestId('remote-disconnect').click();
		await sheet.getByTestId('remote-code').waitFor();
	});

	it('the native app lists the TV and controls it', { skip: !DEVICE, timeout: 900000 }, async () => {
		const receivers = async () =>
			(await (await fetch(`${base}/api/user/remote/receivers`, { headers: { Authorization: `Bearer ${tvToken}` } })).json()).receivers;
		const [receiver] = await receivers();
		const command = (body) =>
			fetch(`${base}/api/user/remote/session/${receiver.id}/command?from=test`, {
				method: 'POST',
				headers: { Authorization: `Bearer ${tvToken}`, 'content-type': 'application/json' },
				body: JSON.stringify(body)
			});
		// Earlier tests left the TV playing: it stops, to leave the emulator its share of the host.
		await command({ type: 'stop' });
		await T(1500);
		const port = new URL(base).port;
		adb('reverse', `tcp:${port}`, `tcp:${port}`);
		adb('shell', 'am', 'force-stop', APP);
		adb(
			'shell', 'am', 'start', '-n', `${APP}/it.micheledg.materialious.app.MainActivity`,
			'--es', 'debug_profile_url', base,
			'--es', 'debug_profile_token', tvToken,
			'--es', 'debug_profile_key', 'bW9jay1tYXN0ZXIta2V5'
		);
		// Other profiles on the device are left alone: the one this test made is picked.
		// The picker comes first: its entry for this test is tapped until the app shows its top bar.
		const remoteButton = await until(
			() => {
				const button = findNode(/^TV remote$/);
				if (button) return button;
				const profile = findNode(/^device-test$/);
				if (profile) adb('shell', 'input', 'tap', String(Math.round(profile.x)), String(Math.round(profile.y)));
				return null;
			},
			'the remote button',
			300000,
			6000
		);
		adb('shell', 'input', 'tap', String(Math.round(remoteButton.x)), String(Math.round(remoteButton.y)));
		await tapNode(/Samsung TV/, 'the TV in the list', 60000);

		// A TV is told who connected; then it plays, which the phone follows. (The emulator shares a host with
		// the TV's browser: the video starts only once the phone is in place.)
		await tv.page.getByText(/^Connected: /).waitFor({ timeout: 60000 });
		assert.equal((await command({ type: 'load', videoId: VIDEO })).status, 202);
		const video = tv.page.locator('.tv-watch video');
		await video.waitFor({ timeout: 30000 });
		await until(() => video.evaluate((element) => !element.paused && element.currentTime > 0.3), 'the TV to play');

		await until(() => findNode(/^Pause$/), 'the controls', 120000, 6000);

		await tapNode(/^Pause$/, 'pause');
		await until(() => video.evaluate((element) => element.paused), 'the TV to pause');
		await tapNode(/^Play$/, 'play', 120000);
		await until(() => video.evaluate((element) => !element.paused), 'the TV to play again');
		const before = await video.evaluate((element) => element.currentTime);
		await tapNode(/^Forward 10 seconds$/, 'forward');
		await until(() => video.evaluate((element, from) => element.currentTime >= from + 9, before), 'the TV to jump ahead');
		await tapNode(/^Mute$/, 'mute');
		await until(() => video.evaluate((element) => element.muted), 'the TV to mute');
		await tapNode(/^Unmute$/, 'unmute');
		await until(() => video.evaluate((element) => !element.muted), 'the TV to unmute');
		if (SHOTS) {
			mkdirSync(SHOTS, { recursive: true });
			writeFileSync(path.join(SHOTS, 'device-remote.png'), execFileSync(ADB, ['-s', DEVICE, 'exec-out', 'screencap', '-p'], { maxBuffer: 16 * 1024 * 1024 }));
		}
		adb('shell', 'am', 'force-stop', APP);
		adb('reverse', '--remove', `tcp:${port}`);
	});

	it('the same account sees its TV with no code', async () => {
		const own = await device(tvToken, { tv: false });
		await own.page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
		const response = await fetch(`${base}/api/user/remote/receivers`, { headers: { Authorization: `Bearer ${tvToken}` } });
		const { receivers } = await response.json();
		assert.equal(receivers.length, 1);
		assert.equal(receivers[0].own, true);
		await own.context.close();
	});
});
