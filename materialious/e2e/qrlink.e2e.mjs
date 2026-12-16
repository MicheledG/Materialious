// QR link sign-in and "sign out other devices", end to end on a real backend.
//
//   npm run test:e2e:qrlink
//
// Starts `vite dev` with the node backend (SQLite in a temp dir), registers accounts over
// HTTP and mocks every Invidious call: nothing leaves the machine. Needs `playwright-core`
// (PLAYWRIGHT_CORE, default /tmp/pw), a Chromium (PLAYWRIGHT_CHROMIUM) and jsQR
// (JSQR, default /tmp/qrpack/j/package/dist/jsQR.js; test tooling only, not a dependency).
// QRLINK_E2E_SHOTS=<dir> keeps screenshots.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import net from 'node:net';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { serialize } = await import('@macfja/serializer');
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? '/tmp/pw/node_modules/playwright-core');
const { BACKEND_CONFIG, CORS, MOCK, TIZEN_UA, answer, avatarSvg, thumbSvg } =
	await import('../scripts/tvMock.mjs');

const JSQR = process.env.JSQR ?? '/tmp/qrpack/j/package/dist/jsQR.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PHONE_UA =
	'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
const PASSWORD_HASH = 'a'.repeat(64);
// Throwaway account the sign-in legs create and then use through the real form.
const linkUser = `linkuser${Math.random().toString(36).slice(2, 8)}`;
const linkPassword = `e2e-${Math.random().toString(36).slice(2)}-Zq7!vL9#xT`;
const SHOTS = process.env.QRLINK_E2E_SHOTS;

let server;
let base;
let browser;
let workdir;
const T = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check, what, timeout = 20000, interval = 150) {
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
	throw new Error(
		`timed out waiting for ${what}${last instanceof Error ? `: ${last.message}` : ''}`
	);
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

async function startServer() {
	if (process.env.QRLINK_E2E_BASE) {
		base = process.env.QRLINK_E2E_BASE;
		return;
	}
	const port = await freePort();
	base = `http://127.0.0.1:${port}`;
	server = spawn(
		process.execPath,
		[
			path.join(root, 'node_modules/vite/bin/vite.js'),
			'dev',
			'--host',
			'127.0.0.1',
			'--port',
			String(port),
			'--strictPort'
		],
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
const post = (route, body, headers = {}) =>
	fetch(`${base}${route}`, {
		method: 'POST',
		headers: { 'content-type': 'application/json', ...headers },
		body: JSON.stringify(body)
	});

async function register(name) {
	const username = `${name}${run}`;
	const created = await post('/api/user/create', {
		username,
		password: { hash: PASSWORD_HASH, salt: 'b'.repeat(22) },
		decryptionKeySalt: 'c'.repeat(22),
		masterKey: { cipher: 'd'.repeat(43), nonce: 'e'.repeat(16) },
		captchaPayload: null
	});
	assert.equal(created.status, 200, 'registration');
	return username;
}

/** A new session of an account: every sign-in is a separate one. */
async function signIn(username) {
	const login = await post('/api/user/login', {
		username,
		passwordHash: PASSWORD_HASH,
		captchaPayload: null
	});
	assert.equal(login.status, 200, 'login');
	return (await login.json()).token;
}

const me = (token) =>
	fetch(`${base}/api/user/me`, { headers: { Authorization: `Bearer ${token}` } });

function seed(token, extra = {}) {
	return {
		materialiousBackendUrl: serialize(base),
		...(token
			? {
					rawMasterKey: serialize('bW9jay1tYXN0ZXIta2V5'),
					materialiousAuthToken: serialize(token),
					authToken: serialize({ username: 'anna', token: 'mock-token', instance: MOCK })
				}
			: {}),
		invidiousInstance: serialize(MOCK),
		backendInUse: serialize('ivg'),
		searchSuggestions: serialize(false),
		youTubeJsAlways: serialize(false),
		sponsorBlock: serialize(false),
		autoplayNextByDefault: serialize(false),
		...extra
	};
}

async function shot(page, name) {
	if (!SHOTS) return;
	mkdirSync(SHOTS, { recursive: true });
	await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

/** A browser context: a TV (1920x1080), a phone (390 px) or a desktop (1440 px); signed in with `token` or not. */
async function device(token, { kind }) {
	const options =
		kind === 'tv'
			? { viewport: { width: 1920, height: 1080 }, userAgent: TIZEN_UA, locale: 'en-US' }
			: kind === 'desktop' || kind === 'classic'
				? { viewport: { width: 1440, height: 900 }, locale: 'en-US' }
				: {
						viewport: { width: 390, height: 844 },
						userAgent: PHONE_UA,
						locale: 'en-US',
						isMobile: true,
						hasTouch: true
					};
	const context = await browser.newContext(options);
	if (token) await context.addCookies([{ name: 'userid', value: token, url: base }]);
	await context.route('**/*', async (route) => {
		const request = route.request();
		const url = request.url();
		if (url === `${base}/api/config`) {
			return route.fulfill({
				contentType: 'application/json',
				body: JSON.stringify({
					...BACKEND_CONFIG,
					internalAuth: true,
					registrationAllowed: true,
					requireAuth: true,
					version: '1.0.0',
					backend: 'materialious'
				})
			});
		}
		if (url.startsWith(base) && !url.includes('mock.invidious')) return route.continue();
		if (/^(data|blob):/.test(url)) return route.continue();
		if (!url.includes('mock.invidious')) return route.abort();
		if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
		const tail = url.slice(url.indexOf('mock.invidious') + 'mock.invidious'.length);
		const parsed = new URL(`http://x${tail.startsWith('/') ? tail : '/' + tail}`);
		const p = decodeURIComponent(parsed.pathname).replace(/^\/+/, '/');
		if (p.startsWith('/vi/'))
			return route.fulfill({
				contentType: 'image/svg+xml',
				headers: CORS,
				body: thumbSvg(p.split('/')[2])
			});
		if (p.startsWith('/ggpht/'))
			return route.fulfill({
				contentType: 'image/svg+xml',
				headers: CORS,
				body: avatarSvg(p.split('/')[2])
			});
		const reply = answer(request.method(), p, parsed, {
			blocked: new Set(),
			unmatched: new Set(),
			videos: [],
			searches: [],
			problems: []
		});
		return route.fulfill({
			status: reply.status,
			contentType: 'application/json',
			headers: CORS,
			body: JSON.stringify(reply.body)
		});
	});
	await context.addInitScript(
		([entries, newInterface]) => {
			if (sessionStorage.getItem('seeded')) return;
			sessionStorage.setItem('seeded', '1');
			for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
			if (newInterface) sessionStorage.setItem('newUiChosen', 'true');
		},
		[
			seed(token, { newInterface: serialize(kind !== 'tv' && kind !== 'classic') }),
			kind !== 'tv' && kind !== 'classic'
		]
	);
	const page = await context.newPage();
	page.on('pageerror', (error) =>
		console.log('  [pageerror]', (error.stack || error.message).slice(0, 700))
	);
	return { context, page };
}

/** The address a QR code on `page` carries, read from the pixels the way a phone camera would. */
async function scanQr(page) {
	const png = await page.getByTestId('qr-code').screenshot();
	const reader = await browser.newPage();
	try {
		await reader.addScriptTag({ path: JSQR });
		return await reader.evaluate(
			async (data) => {
				const image = new Image();
				image.src = data;
				await image.decode();
				const canvas = document.createElement('canvas');
				canvas.width = image.width;
				canvas.height = image.height;
				const context = canvas.getContext('2d');
				context.drawImage(image, 0, 0);
				const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
				const found = globalThis.jsQR(pixels.data, canvas.width, canvas.height);
				return found ? found.data : null;
			},
			`data:image/png;base64,${png.toString('base64')}`
		);
	} finally {
		await reader.close();
	}
}

/** Waits for the TV's code; a failure keeps what the screen showed. */
async function tvCode(page) {
	try {
		await page.getByTestId('tv-signin-code').waitFor({ timeout: 30000 });
	} catch (error) {
		await shot(page, 'tv-code-missing');
		console.log(
			'  [tv screen]',
			(await page.locator('body').innerText()).slice(0, 300).replace(/\n/g, ' | ')
		);
		throw error;
	}
}

const codeOf = async (page, testid) => (await page.getByTestId(testid).textContent()).trim();

describe('QR link sign-in', () => {
	let owner;
	let tokenA;
	let tokenB;

	before(async () => {
		workdir = mkdtempSync(path.join(tmpdir(), 'materialious-qrlink-e2e-'));
		await startServer();
		const names = readdirSync(path.join(homedir(), '.cache/ms-playwright')).filter(
			(n) => n.startsWith('chromium-') && !n.includes('headless')
		);
		const chrome =
			process.env.PLAYWRIGHT_CHROMIUM ??
			path.join(homedir(), '.cache/ms-playwright', names.sort().at(-1), 'chrome-linux64/chrome');
		assert.ok(existsSync(chrome), `chromium at ${chrome}`);
		browser = await chromium.launch({ executablePath: chrome });
		owner = await register('qrowner');
		tokenA = await signIn(owner);
		tokenB = await signIn(owner);
	});

	after(async () => {
		await browser?.close();
		server?.kill('SIGTERM');
		if (workdir) rmSync(workdir, { recursive: true, force: true });
	});

	it('serves the Digital Asset Links file for the native app', async () => {
		const response = await fetch(`${base}/.well-known/assetlinks.json`);
		assert.equal(response.status, 200);
		assert.match(response.headers.get('content-type'), /application\/json/);
		const [entry] = await response.json();
		assert.deepEqual(entry.relation, ['delegate_permission/common.handle_all_urls']);
		assert.equal(entry.target.namespace, 'android_app');
		assert.equal(entry.target.package_name, 'it.micheledg.materialious');
		assert.match(entry.target.sha256_cert_fingerprints[0], /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
	});

	it('a TV shows a big code, a QR code and a countdown; a signed-in phone confirms and the TV signs in', async () => {
		const tv = await device(null, { kind: 'tv' });
		const phone = await device(tokenA, { kind: 'phone' });
		try {
			await tv.page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
			await tvCode(tv.page);
			const shown = await codeOf(tv.page, 'tv-signin-code');
			assert.match(shown, /^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
			const code = shown.replace('-', '');

			// Sizes on a 1920x1080 screen.
			const qr = await tv.page.getByTestId('qr-code').boundingBox();
			assert.ok(qr.width >= 420 && qr.height >= 420, `QR is ${qr.width}x${qr.height}`);
			const digits = await tv.page
				.getByTestId('tv-signin-code')
				.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
			assert.ok(digits >= 96, `code digits are ${digits}px`);
			const left = Number(await tv.page.getByTestId('code-countdown').getAttribute('data-left'));
			assert.ok(left > 290 && left <= 300, `countdown starts at ${left} s`);
			assert.match(await tv.page.getByTestId('code-countdown').innerText(), /^\d:\d\d$/);
			await shot(tv.page, 'tv-signin-qr');

			const url = await scanQr(tv.page);
			assert.equal(url, `${base}/link?c=${code}&k=q`);

			await phone.page.goto(url, { waitUntil: 'domcontentloaded' });
			await phone.page.getByTestId('link-confirm').waitFor({ timeout: 20000 });
			assert.equal(
				(await phone.page.getByTestId('link-code').textContent()).trim(),
				`${code.slice(0, 4)}-${code.slice(4)}`
			);
			await T(400);
			await shot(phone.page, 'phone-link-confirm');
			await phone.page.getByTestId('link-confirm').click();
			await phone.page.getByText('Sign-in details sent.').waitFor({ timeout: 10000 });

			// The TV received the sign-in and left the code screen.
			await until(
				async () => (await tv.page.locator('.tv-signin').count()) === 0,
				'the TV to sign in',
				30000
			);
			await shot(tv.page, 'tv-signed-in');
		} finally {
			await tv.context.close();
			await phone.context.close();
		}
	});

	it('a signed-out phone that opens the link of a screen waiting for a sign-in is sent to sign in first, and the link is kept', async () => {
		const tv = await device(null, { kind: 'tv' });
		const phone = await device(null, { kind: 'phone' });
		try {
			await tv.page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
			await tvCode(tv.page);
			const url = await scanQr(tv.page);
			await phone.page.goto(url, { waitUntil: 'domcontentloaded' });
			await phone.page.waitForURL(/\/login\/internal/, { timeout: 20000 });
			assert.equal(
				await phone.page.evaluate(() => sessionStorage.getItem('pendingLink')),
				new URL(url).search
			);
			await shot(phone.page, 'phone-link-signed-out');
		} finally {
			await tv.context.close();
			await phone.context.close();
		}
	});

	for (const leg of ['register', 'login']) {
		it(`a signed-out phone that opens a TV's link, then ${leg === 'register' ? 'creates an account' : 'logs in'}, comes back to the link and signs the TV in`, async () => {
			const tv = await device(null, { kind: 'tv' });
			const phone = await device(null, { kind: 'phone' });
			try {
				await tv.page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
				await tvCode(tv.page);
				const code = (await codeOf(tv.page, 'tv-signin-code')).replace('-', '');
				const url = await scanQr(tv.page);

				await phone.page.goto(url, { waitUntil: 'domcontentloaded' });
				await phone.page.waitForURL(/\/login\/internal/, { timeout: 20000 });
				await phone.page.locator('#username').waitFor({ timeout: 20000 });
				if (leg === 'register') {
					await phone.page.getByRole('button', { name: 'I need to register' }).click();
				}
				await phone.page.locator('#username').fill(linkUser);
				await phone.page.locator('#password').fill(linkPassword);
				await shot(phone.page, `phone-pending-${leg}`);
				await phone.page
					.getByRole('button', {
						name: leg === 'register' ? 'Create account' : 'Login',
						exact: true
					})
					.click();

				// Back on the link, with the pending query consumed.
				await phone.page.waitForURL(/\/link\?/, { timeout: 60000 });
				assert.equal(new URL(phone.page.url()).search, new URL(url).search);
				await phone.page.getByTestId('link-confirm').waitFor({ timeout: 30000 });
				assert.equal(await phone.page.evaluate(() => sessionStorage.getItem('pendingLink')), null);
				assert.equal(
					(await phone.page.getByTestId('link-code').textContent()).trim(),
					`${code.slice(0, 4)}-${code.slice(4)}`
				);
				await shot(phone.page, `phone-pending-${leg}-confirm`);
				await phone.page.getByTestId('link-confirm').click();
				await phone.page.getByText('Sign-in details sent.').waitFor({ timeout: 10000 });
				await until(
					async () => (await tv.page.locator('.tv-signin').count()) === 0,
					'the TV to sign in',
					30000
				);
			} finally {
				await tv.context.close();
				await phone.context.close();
			}
		});
	}

	it('the code is replaced by a new one when it runs out, and the old one stops working', async () => {
		const tv = await device(null, { kind: 'tv' });
		try {
			await tv.page.clock.install();
			await tv.page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
			await tvCode(tv.page);
			const first = await codeOf(tv.page, 'tv-signin-code');
			assert.equal((await fetch(`${base}/api/user/quickConnect/${first}`)).status, 200);
			await tv.page.clock.fastForward('04:59');
			await tv.page.clock.runFor(1500);
			await until(
				async () => (await codeOf(tv.page, 'tv-signin-code')) !== first,
				'a new code',
				15000
			);
			assert.equal(
				(await fetch(`${base}/api/user/quickConnect/${first}`)).status,
				404,
				'the old code is closed'
			);
		} finally {
			await tv.context.close();
		}
	});

	it('a signed-in device shows a code and a QR code; a signed-out phone that opens it is signed in', async () => {
		const desktop = await device(tokenA, { kind: 'desktop' });
		const phone = await device(null, { kind: 'phone' });
		try {
			await desktop.page.goto(`${base}/settings?section=account`, {
				waitUntil: 'domcontentloaded'
			});
			await desktop.page.getByRole('button', { name: 'Show code' }).click({ timeout: 30000 });
			await desktop.page.getByTestId('qc-code').waitFor();
			const code = await codeOf(desktop.page, 'qc-code');
			assert.match(code, /^[0-9A-Z]{8}$/);
			await desktop.page.getByTestId('qc-code').scrollIntoViewIfNeeded();
			await shot(desktop.page, 'desktop-settings-code');
			const url = await scanQr(desktop.page);
			assert.equal(url, `${base}/link?c=${code}&k=q`);

			await phone.page.goto(url, { waitUntil: 'domcontentloaded' });
			await desktop.page
				.getByRole('button', { name: 'Send sign-in details' })
				.click({ timeout: 20000 });
			await until(
				async () =>
					(await phone.page.evaluate(() => localStorage.getItem('rawMasterKey'))) !== null,
				'the phone to sign in',
				20000
			);
			await shot(phone.page, 'phone-signed-in');
		} finally {
			await desktop.context.close();
			await phone.context.close();
		}
	});

	it('the TV phone-link panel shows a big code and QR code; another account links by opening it', async () => {
		const guest = await register('qrguest');
		const guestToken = await signIn(guest);
		const tv = await device(tokenA, { kind: 'tv' });
		const phone = await device(guestToken, { kind: 'phone' });
		try {
			await tv.page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
			await tv.page.waitForSelector('.tv-root', { timeout: 30000 });
			await until(async () => {
				const response = await fetch(`${base}/api/user/remote/receivers`, {
					headers: { Authorization: `Bearer ${tokenA}` }
				});
				return (await response.json()).receivers.length === 1;
			}, 'the TV to register');
			await tv.page.getByRole('button', { name: 'Settings' }).click();
			await tv.page.getByTestId('tv-link-phone').click();
			await tv.page.getByTestId('tv-link-code').waitFor({ timeout: 10000 });
			const code = await codeOf(tv.page, 'tv-link-code');
			assert.match(code, /^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
			const qr = await tv.page.getByTestId('qr-code').boundingBox();
			assert.ok(qr.width >= 420, `QR is ${qr.width} px`);
			const digits = await tv.page
				.getByTestId('tv-link-code')
				.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
			assert.ok(digits >= 96, `code digits are ${digits}px`);
			await shot(tv.page, 'tv-link-phone-qr');

			const url = await scanQr(tv.page);
			assert.equal(url, `${base}/link?c=${code.replace('-', '')}&k=p`);
			await phone.page.goto(url, { waitUntil: 'domcontentloaded' });
			await phone.page.getByTestId('link-confirm').click({ timeout: 20000 });
			await phone.page.getByText('Connected: Samsung TV').waitFor({ timeout: 10000 });
			await tv.page.getByText('Connected: Phone').waitFor({ timeout: 8000 });
		} finally {
			await tv.context.close();
			await phone.context.close();
		}
	});

	it('the classic interface shows the same: QR code beside the code, the link confirmation, sign out other devices', async () => {
		const classic = await device(tokenA, { kind: 'classic' });
		const other = await device(tokenA, { kind: 'phone' });
		try {
			await classic.page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
			await classic.page
				.locator('button:has(i:text-is("settings"))')
				.first()
				.click({ timeout: 30000 });
			await classic.page
				.getByRole('tab', { name: /Materialious account|Account/ })
				.first()
				.click({ timeout: 20000 })
				.catch(async (error) => {
					await shot(classic.page, 'classic-settings-failed');
					throw error;
				});
			await classic.page.getByRole('button', { name: 'Show code' }).click({ timeout: 20000 });
			await classic.page.getByTestId('qc-code').waitFor();
			await classic.page.getByTestId('qc-code').scrollIntoViewIfNeeded();
			await shot(classic.page, 'classic-settings-code');
			const code = await codeOf(classic.page, 'qc-code');
			assert.equal(await scanQr(classic.page), `${base}/link?c=${code}&k=q`);
			await classic.page.getByTestId('logout-others').scrollIntoViewIfNeeded();
			await classic.page.getByTestId('logout-others').click();
			await T(400);
			await shot(classic.page, 'classic-logout-others');

			// A signed-in device opening a code another signed-in device shows has nothing to do with it.
			await other.page.goto(`${base}/link?c=${code}&k=q`, { waitUntil: 'domcontentloaded' });
			await other.page.getByText('This device is already signed in.').waitFor({ timeout: 20000 });
		} finally {
			await classic.context.close();
			await other.context.close();
		}
		const tv = await device(null, { kind: 'tv' });
		const old = await device(tokenA, { kind: 'classic' });
		try {
			await tv.page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
			await tvCode(tv.page);
			await old.page.goto(await scanQr(tv.page), { waitUntil: 'domcontentloaded' });
			await old.page.getByTestId('link-confirm').waitFor({ timeout: 20000 });
			await shot(old.page, 'classic-link-confirm');
			await old.page.getByTestId('link-confirm').click();
			await until(
				async () => (await tv.page.locator('.tv-signin').count()) === 0,
				'the TV to sign in',
				30000
			);
		} finally {
			await tv.context.close();
			await old.context.close();
		}
	});

	it('signing out other devices ends their sessions and remote streams; this one stays', async () => {
		const tokenC = await signIn(owner);
		const stream = await fetch(`${base}/api/user/remote/receiver?id=qrlink-test-device&name=TV`, {
			headers: { Authorization: `Bearer ${tokenC}` }
		});
		assert.equal(stream.status, 200);
		const reader = stream.body.getReader();
		await reader.read();
		let ended = false;
		const watching = (async () => {
			try {
				for (;;) {
					const { done } = await reader.read();
					if (done) break;
				}
			} catch {
				// An aborted read also ends it.
			}
			ended = true;
		})();

		assert.equal((await me(tokenA)).status, 200);
		assert.equal((await me(tokenB)).status, 200);
		assert.equal((await me(tokenC)).status, 200);
		assert.equal(
			(await fetch(`${base}/api/user/session/others`, { method: 'DELETE' })).status,
			401,
			'needs a session'
		);

		const phone = await device(tokenA, { kind: 'phone' });
		try {
			await phone.page.goto(`${base}/settings?section=account`, { waitUntil: 'domcontentloaded' });
			await phone.page.getByTestId('logout-others').click({ timeout: 30000 });
			await T(300);
			await shot(phone.page, 'phone-logout-others');
			await phone.page.getByTestId('logout-others-confirm').click();
			// The toast carries the count the request returned: at least tokenB and tokenC.
			const toast = phone.page.getByText(/^\d+ other devices signed out$/);
			await toast.waitFor({ timeout: 10000 });
			assert.ok(Number.parseInt(await toast.innerText(), 10) >= 2);
			await shot(phone.page, 'phone-logout-others-toast');
		} finally {
			await phone.context.close();
		}

		assert.equal((await me(tokenA)).status, 200, 'this device stays signed in');
		assert.equal((await me(tokenB)).status, 401, 'another device is refused on its next request');
		assert.equal((await me(tokenC)).status, 401);
		await until(() => ended, 'the other device remote stream to end', 5000);
		await watching;
	});
});
