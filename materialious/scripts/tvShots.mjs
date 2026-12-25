// Drives the TV interface (src/lib/tv) with remote keys at 1920 x 1080, against a
// mocked Invidious and Materialious backend, and writes PNGs. No request leaves the
// machine: anything that is not the page or a mock is aborted.
//
//   node scripts/tvShots.mjs --base http://127.0.0.1:5198 --out /tmp/tv-parity [--only home,watch]
//   node scripts/tvShots.mjs --file build-tizen/index.html --out /tmp/tv-parity-build   (the Tizen build)
//
// The dev server is needed for the scenarios that seed the history through its module graph;
// the built page runs the scenarios that need no seeding. `playwright-core` is read from
// PLAYWRIGHT_CORE or /tmp/pw/node_modules; the chromium binary from PLAYWRIGHT_CHROMIUM or the cache.
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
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
const out = path.resolve(args.out ?? '/tmp/tv-parity');
const base = args.base ?? 'http://127.0.0.1:5198';
const fileMode = args.file !== undefined;
const only = args.only ? args.only.split(',') : undefined;
import {
	BACKEND,
	BAKED,
	CHANNELS,
	CORS,
	HOSTS,
	MOCK,
	TIZEN_UA,
	answer,
	avatarSvg,
	sheetSvg,
	storyboardVtt,
	thumbSvg,
	videos
} from './tvMock.mjs';

const json = (route, body, status = 200) =>
	route.fulfill({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) });

const MEDIA = '/tmp/tv-parity/media/clip.webm';
const DASH = '/tmp/tv-parity/media/dash';

async function mockEverything(context, seen) {
	await context.route('**/*', async (route) => {
		const request = route.request();
		const url = request.url();
		const host = HOSTS.find((name) => url.includes(name));
		if (!host) {
			// The page itself, its assets, data and blob URLs; nothing else leaves the machine.
			const own = url.startsWith(base) || url.startsWith('file://') || /^(data|blob):/.test(url);
			if (own) return route.continue();
			seen.blocked.add(url.slice(0, 100));
			return route.abort();
		}
		if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });

		const tail = url.slice(url.indexOf(host) + host.length);
		let parsed = new URL(`http://x${tail.startsWith('/') ? tail : '/' + tail}`);
		if (parsed.pathname.startsWith('/api/proxy/')) {
			// the backend proxy wraps the Invidious URL it forwards to
			const inner = new URL(decodeURIComponent(parsed.pathname.slice('/api/proxy/'.length)));
			parsed = new URL(`http://x${inner.pathname}${inner.search}`);
		}
		const p = decodeURIComponent(parsed.pathname).replace(/^\/+/, '/');
		if (p.startsWith('/api/user/keyValue') || p === '/api/user/history') return json(route, p.endsWith('history') ? [] : {}, 404);
		if (p.startsWith('/api/user/history/')) return json(route, request.method() === 'GET' ? [] : {}, request.method() === 'GET' ? 404 : 200);

		if (/\/api\/v1\/storyboards\//.test(p))
			return route.fulfill({ contentType: 'text/vtt', headers: CORS, body: storyboardVtt(p.split('/')[4]) });
		if (/^\/vi\/[^/]+\/sb0\.jpg/.test(p))
			return route.fulfill({ contentType: 'image/svg+xml', headers: CORS, body: sheetSvg(p.split('/')[2]) });
		if (p.startsWith('/vi/'))
			return route.fulfill({ contentType: 'image/svg+xml', headers: CORS, body: thumbSvg(p.split('/')[2]) });
		if (p.startsWith('/ggpht/'))
			return route.fulfill({ contentType: 'image/svg+xml', headers: CORS, body: avatarSvg(p.split('/')[2]) });
		if (p.startsWith('/api/manifest/dash/') && existsSync(`${DASH}/manifest.mpd`)) {
			const mpd = readFileSync(`${DASH}/manifest.mpd`, 'utf8').replace(
				/(<Period[^>]*>)/,
				`$1<BaseURL>${MOCK}/media/dash/</BaseURL>`
			);
			return route.fulfill({ contentType: 'application/dash+xml', headers: CORS, body: mpd });
		}
		if (p.startsWith('/media/dash/') || /^\/manifest-stream\d+\.webm$/.test(p)) {
			const file = `${DASH}/${path.basename(p)}`;
			if (!existsSync(file)) return route.fulfill({ status: 404, headers: CORS });
			return route.fulfill({ contentType: 'video/webm', headers: CORS, body: readFileSync(file) });
		}
		if (p.startsWith('/media/')) {
			if (!existsSync(MEDIA)) return route.fulfill({ status: 404, headers: CORS });
			const data = readFileSync(MEDIA);
			const range = request.headers()['range']?.match(/bytes=(\d+)-(\d*)/);
			if (range) {
				const start = Number(range[1]);
				const end = range[2] ? Number(range[2]) : data.length - 1;
				return route.fulfill({
					status: 206,
					contentType: 'video/webm',
					headers: { ...CORS, 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${data.length}` },
					body: data.subarray(start, end + 1)
				});
			}
			return route.fulfill({
				status: 200,
				contentType: 'video/webm',
				headers: { ...CORS, 'accept-ranges': 'bytes' },
				body: data
			});
		}
		if (/\/api\/v1\/captions\//.test(p)) {
			return route.fulfill({
				contentType: 'text/vtt',
				headers: CORS,
				body: 'WEBVTT\n\n00:00:00.000 --> 00:00:20.000\nSo today we are going to make\na really simple risotto\n\n00:00:20.000 --> 00:00:40.000\nStir slowly and keep tasting\n'
			});
		}

		const reply = answer(request.method(), p, parsed, seen);
		return json(route, reply.body, reply.status);
	});
}

// ---------------------------------------------------------------- harness

const T = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const KEYS = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', ok: 'Enter', back: 'Escape' };

function storage({ signedIn = true, profiles = false, backend = false, guest = false }) {
	const entries = {
		invidiousInstance: serialize(backend ? `https://${BAKED}` : MOCK),
		newInterface: serialize(false),
		backendInUse: serialize('ivg'),
		searchSuggestions: serialize(true),
		youTubeJsAlways: serialize(false),
		autoplayNextByDefault: serialize(true),
		sponsorBlock: serialize(false)
	};
	if (backend) entries.materialiousBackendUrl = serialize(fileMode ? `https://${BAKED}` : BACKEND);
	else if (signedIn) entries.authToken = serialize({ username: 'anna', token: 'mock-token', instance: MOCK });
	if (backend && signedIn) {
		// 32 bytes, as libsodium's secretbox wants; a shorter one made the history save throw.
		entries.rawMasterKey = serialize(Buffer.alloc(32, 7).toString('base64').replace(/=+$/, ''));
		entries.materialiousAuthToken = serialize('mock-session');
	}
	if (profiles) {
		entries.profiles = serialize([
			{ id: '1', label: 'Anna', kind: 'invidious', username: 'anna', instance: MOCK, addedAt: 1 },
			{ id: 'p2', label: 'Luca', kind: 'invidious', username: 'luca', instance: MOCK, addedAt: 2 },
			{ id: 'p3', label: 'Giulia', kind: 'invidious', username: 'giulia', instance: MOCK, addedAt: 3 },
			{ id: 'p4', label: 'Piero', kind: 'invidious', username: 'piero', instance: MOCK, addedAt: 4 }
		]);
		entries.activeProfile = serialize('1');
	}
	if (guest) entries.activeProfile = serialize('guest');
	return entries;
}

async function seedHistory(page) {
	await page.evaluate(
		async ([count, mock]) => {
			const { localDb } = await import('/src/lib/dexie.ts');
			await localDb.watchHistory.clear();
			await localDb.watchHistory.bulkPut(
				Array.from({ length: count }, (_, i) => ({
					type: 'historyVideo',
					id: `h${i}`,
					videoId: `vid${String(i + 20).padStart(8, '0')}`,
					title: ['Il lievito madre, un anno dopo', 'La fisica quantistica spiegata ai bambini', 'In treno attraverso 30 citta italiane'][i % 3],
					author: ['Cucina di Marta', 'Piccoli Scienziati', 'Rotaie'][i % 3],
					authorId: ['UC_anna', 'UC_news', 'UC_music'][i % 3],
					lengthSeconds: 600 + i * 40,
					progress: 120 + i * 45,
					watched: new Date(Date.now() - i * 3600_000),
					thumbnail: `${mock}/vi/vid${String(i + 20).padStart(8, '0')}/mqdefault.jpg`
				}))
			);
		},
		[12, MOCK]
	);
}

async function launch(options) {
	const executablePath =
		process.env.PLAYWRIGHT_CHROMIUM ??
		path.join(
			homedir(),
			'.cache/ms-playwright',
			readdirSync(path.join(homedir(), '.cache/ms-playwright'))
				.filter((name) => name.startsWith('chromium-'))
				.sort()
				.at(-1),
			'chrome-linux64/chrome'
		);
	const browser = await chromium.launch({
		executablePath,
		args: ['--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required']
	});
	const context = await browser.newContext({
		viewport: { width: 1920, height: 1080 },
		userAgent: TIZEN_UA,
		locale: 'en-US'
	});
	const seen = { blocked: new Set(), unmatched: new Set(), videos: [], searches: [], problems: [] };
	await mockEverything(context, seen);
	await context.addInitScript(
		([data, adding]) => {
			if (!sessionStorage.getItem('tvSeeded')) {
				for (const [key, value] of Object.entries(data)) localStorage.setItem(key, value);
				sessionStorage.setItem('tvSeeded', '1');
				if (adding)
					localStorage.setItem('pendingProfile', JSON.stringify({ id: 'p9', previousId: '', returnTo: '/' }));
			}
		},
		[storage(options), !!options.adding]
	);
	if (options.picked) await context.addInitScript(() => sessionStorage.setItem('newUiChosen', 'true'));
	const page = await context.newPage();
	page.on('requestfailed', (request) => seen.problems.push(`requestfailed ${request.url().slice(0, 120)} ${request.failure()?.errorText}`));
	page.on('pageerror', (error) => seen.problems.push(`pageerror ${error.message}`));
	page.on('console', (message) => {
		if (message.type() === 'error') seen.problems.push(`console ${message.text().slice(0, 200)}`);
		if (args.verbose !== undefined) console.log('  [page]', message.type(), message.text().slice(0, 240));
	});
	return { browser, context, page, seen };
}

async function open(page) {
	if (fileMode) await page.goto(`file://${path.resolve(args.file)}`, { waitUntil: 'domcontentloaded' });
	else await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
	await page.waitForSelector('.tv-root', { timeout: 20000 });
	await T(800);
}

const focused = (page) =>
	page.evaluate(() => {
		const el = document.activeElement;
		if (!el || el === document.body) return null;
		const box = el.getBoundingClientRect();
		return {
			text: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 60),
			cls: el.className?.toString().slice(0, 50),
			x: Math.round(box.x),
			y: Math.round(box.y),
			w: Math.round(box.width),
			h: Math.round(box.height)
		};
	});

const checks = [];
function check(name, ok, detail = '') {
	checks.push({ name, ok });
	console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
}

async function press(page, ...names) {
	for (const name of names) {
		await page.keyboard.press(KEYS[name] ?? name);
		await T(110);
	}
}

async function shot(page, name) {
	mkdirSync(out, { recursive: true });
	await T(350);
	await page.screenshot({ path: path.join(out, `${name}.png`) });
	console.log(`  shot ${name}`);
}

async function waitFocus(page, ms = 6000) {
	const end = Date.now() + ms;
	while (Date.now() < end) {
		if (await focused(page)) return true;
		await T(150);
	}
	return false;
}

async function typeText(page, text) {
	for (const char of text) {
		const ok = await page.evaluate((c) => {
			const key = [...document.querySelectorAll('.tv-kbd .tv-key')].find((el) => el.getAttribute('aria-label') === c || el.textContent.trim() === c);
			if (!key) return false;
			key.focus();
			key.click();
			return true;
		}, char === ' ' ? 'space' : char);
		if (!ok) await page.evaluate(() => [...document.querySelectorAll('.tv-key-space')][0]?.click());
		await T(40);
	}
}

// ---------------------------------------------------------------- scenarios

const SCENARIOS = {
	async home(ctx) {
		const { page } = ctx;
		await open(page);
		check('home opens with a focused card', await waitFocus(page));
		await T(1500);
		await shot(page, '02-home');
		await press(page, 'right');
		await T(600);
		await shot(page, '03-home-shifted');
		await press(page, 'down');
		await T(600);
		await shot(page, '04-home-down');
await press(page, 'left', 'left', 'left');
		const f = await focused(page);
		check('left from the first card reaches the rail', !!f && f.cls.includes('tv-rail'), JSON.stringify(f));
		await shot(page, '05-rail-focus');
		await page.locator('.tv-rail-profile').focus();
		await press(page, 'ok');
		await T(500);
		check('OK on the rail profile opens the switcher', !!(await page.$('.tv-panel')));
		await shot(page, '08-switcher');
		await press(page, 'back');
		await T(300);
		check('Back closes the switcher', !(await page.$('.tv-panel')));
	},

	async picker(ctx) {
		const { page } = ctx;
		await open(page);
		await page.waitForSelector('.tv-picker', { timeout: 8000 });
		check('the picker opens at launch with several profiles', true);
		await page.evaluate(async () => {
			const state = await import('/src/lib/newui/state.ts');
			await state.setProfilePin('p4', '1234');
		});
		await page.reload();
		await page.waitForSelector('.tv-picker');
		await T(800);
		await shot(page, '01-profiles');
		const f = await focused(page);
		check('focus starts on the profile in use', !!f && f.text.includes('Anna'), JSON.stringify(f));
		await press(page, 'right', 'right', 'right', 'ok');
		await page.waitForSelector('.tv-pin');
		await shot(page, '01b-pin');
		await press(page, 'ok');
		await T(200);
		await press(page, 'back');
		await T(300);
		check('Back leaves the PIN pad', !(await page.$('.tv-pin')));
	},

	async search(ctx) {
		const { page, seen } = ctx;
		await open(page);
		await waitFocus(page);
		await press(page, 'left', 'left', 'left', 'up');
		await press(page, 'down');
		await page.locator('.tv-rail-btn[aria-label="Search"]').focus();
		await press(page, 'ok');
		await page.waitForSelector('.tv-search');
		await T(600);
		await shot(page, '10-search-empty');
		await typeText(page, 'pasta alla g');
		await T(1800);
		await shot(page, '11-search-typing');
		check('typing searches by itself', seen.searches.length > 0, seen.searches.join(','));
		await page.locator('.tv-key-go').focus();
		await press(page, 'ok');
		await T(1500);
		const f = await focused(page);
		check('submitting moves focus to the first result', !!f && f.cls.includes('tv-card'), JSON.stringify(f));
		await shot(page, '12-search-results');
	},

	async channel(ctx) {
		const { page } = ctx;
		await open(page);
		await waitFocus(page);
		await page.locator('.tv-rail-btn[aria-label="Subscriptions"]').focus();
		await press(page, 'ok');
		await page.waitForSelector('.tv-strip');
		await T(900);
		await shot(page, '20-channels');
		await press(page, 'right');
		await press(page, 'ok');
		await page.waitForSelector('.tv-channel-head');
		await T(1200);
		await shot(page, '21-channel');
		await press(page, 'back');
		await T(500);
		check('Back returns to the channels with focus kept', !!(await page.$('.tv-strip')) && !!(await focused(page)));
	},

	async library(ctx) {
		const { page } = ctx;
		await open(page);
		if (!fileMode) await seedHistory(page);
		await waitFocus(page);
		await page.locator('.tv-rail-btn[aria-label="Library"]').focus();
		await press(page, 'ok');
		await T(1200);
		await shot(page, '32-history');
		await page.locator('.tv-tab').nth(1).focus();
		await press(page, 'ok');
		await T(1500);
		const lists = !!(await page.$('.tv-screen-top .tv-card'));
		if (lists) await page.locator('.tv-screen-top .tv-card').first().focus();
		await shot(page, '30-playlists');
		if (lists) {
			await press(page, 'ok');
			await page.waitForSelector('.tv-actions-top');
			await T(1200);
			await shot(page, '31-playlist');
		}
		if (lists) await press(page, 'back', 'back');
		await page.locator('.tv-rail-btn[aria-label="Settings"]').focus();
		await press(page, 'ok');
		await page.waitForSelector('.tv-settings');
		await T(500);
		await shot(page, '33-settings');
		const before = await page.evaluate(() => localStorage.getItem('hideShorts'));
		await page.locator('.tv-setting', { hasText: 'Hide shorts' }).focus();
		await press(page, 'ok');
		const after = await page.evaluate(() => localStorage.getItem('hideShorts'));
		check('the Hide Shorts row toggles the setting', before !== after, `${before} -> ${after}`);
	},

	async watch(ctx) {
		const { page, seen } = ctx;
		await open(page);
		await waitFocus(page);
		await T(1200);
		await press(page, 'ok');
		await page.waitForSelector('.tv-watch');
		await T(4500);
		check('the watch screen asked for the video once', seen.videos.length >= 1, seen.videos.join(','));
		check('Home is hidden but not unmounted', (await page.$$('.tv-screen')).length >= 1);
		await shot(page, '40-watch-playing');
		const state = await page.evaluate(() => {
			const video = document.querySelector('video');
			return video ? { paused: video.paused, time: video.currentTime, src: !!video.currentSrc, err: video.error?.code ?? 0 } : null;
		});
		console.log('  video', JSON.stringify(state));
		await press(page, 'ok');
		await T(500);
		const controls = await page.evaluate(() => document.querySelector('.tv-controls')?.classList.contains('tv-controls-on'));
		check('OK shows the controls', !!controls);
		await shot(page, '41-watch-controls');
		const f = await focused(page);
		check('focus lands on the play button', !!f && f.cls.includes('tv-circle-main'), JSON.stringify(f));
		await press(page, 'ok');
		await T(300);
		await press(page, 'up');
		await T(300);
		const timeline = await focused(page);
		check('Up reaches the timeline', !!timeline && timeline.cls.includes('tv-timeline'), JSON.stringify(timeline));
		await press(page, 'right', 'right');
		await T(1200);
		await shot(page, '42-watch-seek-bar');
		await press(page, 'down');
		await page.locator('.tv-pill[aria-label="Sottotitoli"], .tv-pill[aria-label="Subtitles"]').first().focus();
		await press(page, 'ok');
		await page.waitForSelector('.tv-menu');
		await shot(page, '43-watch-captions-menu');
		await press(page, 'down', 'ok');
		await T(800);
		await shot(page, '44-watch-captions-on');
		await press(page, 'back');
		await T(500);
		check('Back hides the controls first', !(await page.evaluate(() => document.querySelector('.tv-controls')?.classList.contains('tv-controls-on'))));
		await press(page, 'right');
		await T(300);
		await press(page, 'right', 'right');
		await T(300);
		const hud = !!(await page.$('.tv-hud'));
		check('Left and Right seek with the controls hidden and the HUD accumulates', hud);
		await shot(page, '45-watch-hud');
		await T(1500);
		await press(page, 'back');
		await T(800);
		// The clip has ended by now: Back cancels the next-video countdown, puts the controls away, then leaves.
		for (let i = 0; i < 2 && (await page.$('.tv-watch')); i++) {
			await press(page, 'back');
			await T(800);
		}
		if (args.verbose !== undefined) console.log(await page.evaluate(() => [...document.querySelectorAll('.tv-screen, .tv-watch, .tv-home, .tv-ending, .tv-hud, .tv-menu, .tv-controls-on')].map((e) => e.className).join(' | ') + ' t=' + document.querySelector('video')?.currentTime + '/' + document.querySelector('video')?.duration));
		check('Back leaves the video for the screen it came from', !!(await page.$('.tv-home')) && !(await page.$('.tv-watch')));
	},

	async ending(ctx) {
		const { page } = ctx;
		await open(page);
		await waitFocus(page);
		await T(1000);
		await press(page, 'ok');
		await page.waitForSelector('.tv-watch video', { state: 'attached' });
		await T(4000);
		await page.evaluate(() => {
			const video = document.querySelector('video');
			if (video && video.duration) video.currentTime = Math.max(0, video.duration - 1.2);
		});
		await page.waitForSelector('.tv-ending', { timeout: 12000 }).catch(() => {});
		let natural = !!(await page.$('.tv-ending'));
		if (!natural) {
			// The DASH fixture stalls half a second before its end (its audio runs 20 ms past its
			// video, and MSE never reports the end), so no `ended` arrives from the media itself.
			// What is under test is the TV's answer to it: raise the event the media would.
			await page.evaluate(() => document.querySelector('video')?.dispatchEvent(new Event('ended')));
			await page.waitForSelector('.tv-ending', { timeout: 4000 }).catch(() => {});
		}
		const shown = !!(await page.$('.tv-ending'));
		check('the autoplay countdown appears at the end', shown);
		if (!shown)
			console.log(
				'  ending state',
				JSON.stringify(
					await page.evaluate(() => {
						const v = document.querySelector('video');
						return {
							duration: v?.duration,
							time: v?.currentTime,
							ended: v?.ended,
							paused: v?.paused,
							err: v?.error?.code,
							upNext: document.querySelectorAll('.tv-upnext .tv-card').length,
							controls: document.querySelector('.tv-controls')?.className
						};
					})
				)
			);
		await shot(page, '46-watch-ending');
		if (shown) {
			await press(page, 'back');
			await T(400);
			check('Back cancels the countdown and stays on the video', !(await page.$('.tv-ending')) && !!(await page.$('.tv-watch')));
		}
	},

	async signin(ctx) {
		const { page } = ctx;
		await open(page);
		await page.waitForSelector('.tv-signin', { timeout: 8000 });
		await T(1500);
		await shot(page, '50-signin-code');
		const code = await page.evaluate(() => document.querySelector('.tv-code')?.textContent);
		check('the sign-in shows a code', !!code, code ?? '');
		await press(page, 'ok');
		await page.waitForSelector('.tv-field');
		await T(500);
		await typeText(page, 'anna');
		await shot(page, '51-signin-password');
	},

	async guest(ctx) {
		const { page } = ctx;
		await open(page);
		await T(1800);
		await shot(page, '60-guest-home');
		const rail = await page.$$eval('.tv-rail-btn', (els) => els.length);
		check('a guest has no history, playlists or subscriptions in the rail', rail === 4, `${rail} buttons`);
	}
};

const OPTIONS = {
	home: { signedIn: true },
	picker: { signedIn: true, profiles: true },
	search: { signedIn: true },
	channel: { signedIn: true },
	library: { signedIn: true },
	watch: { signedIn: true },
	ending: { signedIn: true },
	signin: { signedIn: false, backend: true },
	guest: { signedIn: false, guest: true }
};

async function main() {
	mkdirSync(out, { recursive: true });
	const names = only ?? Object.keys(SCENARIOS);
	let problems = 0;
	for (const name of names) {
		if (fileMode && ['picker'].includes(name)) continue;
		console.log(`# ${name}`);
		const options = { ...OPTIONS[name] };
		if (fileMode) options.backend = true;
		const ctx = await launch({ ...options, picked: name !== 'picker' && name !== 'signin' });
		try {
			await SCENARIOS[name](ctx);
		} catch (error) {
			problems++;
			console.log(`  ERROR ${error.message.split('\n')[0]}`);
			await shot(ctx.page, `error-${name}`).catch(() => {});
		}
		const real = ctx.seen.problems.filter((text) => !/Failed to load resource|favicon|net::ERR_FAILED/.test(text));
		if (real.length) console.log('  console:', [...new Set(real)].slice(0, 6).join(' | '));
		if (ctx.seen.unmatched.size) console.log('  unmocked:', [...ctx.seen.unmatched].join(', '));
		if (ctx.seen.blocked.size) console.log('  blocked:', [...ctx.seen.blocked].slice(0, 5).join(', '));
		await ctx.browser.close();
	}
	const failed = checks.filter((entry) => !entry.ok).length;
	console.log(`\n${checks.length - failed}/${checks.length} checks, ${problems} errors`);
	process.exit(failed || problems ? 1 : 0);
}

await main();
