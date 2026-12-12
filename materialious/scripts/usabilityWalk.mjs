// Task-based usability walkthrough of the classic (Beer CSS) and the new interface, on mocks only
// (scripts/newuiShots.mjs): no request leaves the machine, no YouTube load.
//
//   node scripts/usabilityWalk.mjs --base http://127.0.0.1:5297 [--out /tmp/walk]
//        [--envs phone,ipadP,ipadL,d1280,d1920] [--engines chromium,webkit] [--ui classic,new]
//        [--tasks 1,2,...] [--debug]
//
// Every task is a scripted user path. `Walk.tap` is one step: it counts, times, and records a
// confusion note when the target is smaller than 44 px on a touch device or had to be scrolled to.
// Results are printed as JSON lines and as a table (walk-results.json in --out).
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { serialize } from '@macfja/serializer';
import { chromium, devices, mockApi, mockBackend, storageFor, waitPage, webkit } from './newuiShots.mjs';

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
const base = args.base ?? 'http://127.0.0.1:5297';
const out = path.resolve(args.out ?? '/tmp/walk');
const T = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MIN_TARGET = 44;
// A parallel run on a dev server answers slowly; a longer wait keeps a slow page from failing a task.
const WAIT = Number(args.wait ?? 15000);

const ENVS = {
	phone: { w: 390, h: 844, touch: true, device: 'Pixel 7' },
	ipadP: { w: 834, h: 1194, touch: true, device: 'iPad Pro 11' },
	ipadL: { w: 1194, h: 834, touch: true, device: 'iPad Pro 11' },
	d1280: { w: 1280, h: 800, touch: false },
	d1920: { w: 1920, h: 1080, touch: false }
};

const PROFILES = [
	{ id: '1', label: 'anna', kind: 'invidious', username: 'anna', instance: 'http://mock.invidious', addedAt: 1 },
	{ id: 'p3', label: 'luca', kind: 'invidious', username: 'luca', instance: 'http://mock.invidious', addedAt: 3 }
];

class Walk {
	constructor(page, env, name) {
		this.page = page;
		this.env = env;
		this.name = name;
		this.steps = 0;
		this.trail = [];
		this.notes = [];
		this.small = [];
		this.started = Date.now();
		this.idle = 0;
	}
	async pause(ms) {
		this.idle += ms;
		await T(ms);
	}
	async tap(locator, what, { scroll = false } = {}) {
		const el = locator.first();
		await el.waitFor({ state: 'visible', timeout: WAIT });
		// Not fully inside the window or inside the scrolling row that clips it: the person has to
		// scroll or swipe first, which is one more step and a place to get lost.
		const hidden = scroll || (await el.evaluate(clippedFromView));
		if (hidden) {
			await el.scrollIntoViewIfNeeded();
			this.steps++;
			this.trail.push('scroll');
			this.notes.push(`needed a scroll or swipe to reach: ${what}`);
		}
		const box = await el.boundingBox();
		if (this.env.touch && box && (box.width < MIN_TARGET - 0.5 || box.height < MIN_TARGET - 0.5))
			this.small.push(`${what} ${Math.round(box.width)}x${Math.round(box.height)}`);
		this.steps++;
		this.trail.push(what);
		await el.click({ timeout: WAIT });
		await this.pause(250);
	}
	// Real key presses into whatever the previous tap focused.
	async type(text, what) {
		this.steps++;
		this.trail.push(what);
		await this.page.keyboard.type(text, { delay: 25 });
		await this.pause(450);
	}
	async key(key, what) {
		this.steps++;
		this.trail.push(what ?? key);
		await this.page.keyboard.press(key);
		await this.pause(250);
	}
	// A pointer over the player reveals its controls (a touch tap does the same on a device).
	async revealControls() {
		const box = await this.page.locator('#player-container, .video-wrap, video').first().boundingBox();
		if (!box) return;
		this.steps++;
		this.trail.push('show player controls');
		await this.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await this.page.mouse.move(box.x + box.width / 2 + 4, box.y + box.height / 2 + 4);
		await this.pause(400);
	}
	note(text) {
		this.notes.push(text);
	}
}

const isUi = (ui, name) => ui === name;

// -------------------------------------------------------------------- tasks

function clippedFromView(node) {
	const r = node.getBoundingClientRect();
	if (r.bottom > innerHeight + 1 || r.top < -1 || r.right > innerWidth + 1 || r.left < -1) return true;
	for (let p = node.parentElement; p && p !== document.body; p = p.parentElement) {
		const style = getComputedStyle(p);
		if (!/(auto|scroll|hidden|clip)/.test(style.overflowX + style.overflowY)) continue;
		const b = p.getBoundingClientRect();
		if (r.right > b.right + 1 || r.left < b.left - 1 || r.bottom > b.bottom + 1 || r.top < b.top - 1)
			return true;
	}
	return false;
}

async function goto(page, url, settle = 1500) {
	await page.goto(`${base}${url}`, { waitUntil: 'domcontentloaded' });
	await waitPage(page, settle);
}

async function playing(page) {
	await T(1500);
	return page.evaluate(() => {
		const v = document.querySelector('video');
		return !!v && (v.currentTime > 0.1 || !v.paused);
	});
}

const watchLink = (page) => page.locator('a[href*="/watch/"]:visible');

const TASKS = {
	1: {
		name: 'Find a video in Subscriptions and play it',
		async run(w, ui) {
			await goto(w.page, '/subscriptions');
			await w.tap(watchLink(w.page), 'tap the first video');
			await w.page.waitForURL(/\/watch\//, { timeout: WAIT });
			await waitPage(w.page, 1200);
			if (!(await w.page.locator('video').count())) throw new Error('no player');
			if (w.engine === 'chromium' && !(await playing(w.page))) w.note('video did not start by itself');
		}
	},
	2: {
		name: 'Search, filter, open a channel',
		async run(w, ui) {
			await goto(w.page, '/subscriptions');
			const field = w.page.locator('input[placeholder="Search"]:visible');
			const opener = (await field.count())
				? field.first()
				: ui === 'classic'
					? w.page.locator('button:has(i:text-is("search")):visible')
					: w.page.getByRole('button', { name: /^search$/i });
			await w.tap(opener, 'open search');
			await w.type('risotto', 'type the query');
			await w.key('Enter', 'submit');
			await w.page.waitForURL(/\/search\//, { timeout: WAIT });
			await waitPage(w.page, 900);
			if (await w.page.getByRole('dialog').filter({ has: w.page.getByPlaceholder(/search/i) }).count()) {
				w.note('the search box reopens over the results and has to be dismissed');
				await w.key('Escape', 'dismiss the reopened search');
			}
			if (ui === 'classic') {
				await w.tap(w.page.locator('summary:has(button:has-text("Filters")):visible'), 'open Filters');
				await w.tap(w.page.locator('details[open] button.small:visible').filter({ hasText: /^\s*(today|this week)/i }), 'pick Upload date: today');
			} else {
				await w.tap(w.page.locator('button:has-text("Upload date"):visible'), 'open Upload date');
				await w.tap(w.page.getByRole('option', { name: /today|this week/i }), 'pick today');
			}
			// Touch: the avatar opens the channel (the author's name hands its tap to the card).
			await w.tap(
				ui === 'classic' && w.env.touch
					? w.page.locator('img[alt="Channel profile"]:visible, nav.align-end > button.circle:visible')
					: w.page.locator('a[href*="/channel/"]:visible'),
				'open a channel'
			);
			await w.page.waitForURL(/\/channel\//, { timeout: WAIT });
		}
	},
	3: {
		name: 'Seek to a chapter',
		player: true,
		async run(w, ui) {
			await goto(w.page, '/watch/vid00000000', 2500);
			if (isUi(ui, 'classic')) {
				const head = w.page.locator('summary#chapter-section');
				await w.tap(head, 'open Chapters', );
				await w.tap(w.page.locator('#chapters li').filter({ hasText: 'Soffritto' }), 'tap chapter 0:25');
			} else {
				const head = w.page.getByRole('button', { name: /^chapters/i }).last();
				await w.tap(head, 'open Chapters', );
				await w.tap(w.page.getByRole('button', { name: /soffritto/i }), 'tap chapter 0:25');
			}
			await T(500);
			const t = await w.page.evaluate(() => document.querySelector('video')?.currentTime ?? -1);
			if (t < 20) throw new Error(`chapter did not seek (t=${t})`);
		}
	},
	4: {
		name: 'Captions on, in Italian',
		player: true,
		async run(w, ui) {
			await goto(w.page, '/watch/vid00000000', 2500);
			await w.revealControls();
			await w.tap(w.page.getByRole('button', { name: /subtitles/i }).first(), 'open Subtitles');
			await w.tap(w.page.locator('#cc-menu li, [role=menu] [role=menuitem], [role=menuitemradio]').filter({ hasText: /italian/i }).first(), 'pick Italian');
		}
	},
	5: {
		name: 'Change the speed',
		player: true,
		async run(w, ui) {
			await goto(w.page, '/watch/vid00000000', 2500);
			await w.revealControls();
			await w.tap(w.page.locator('#player-controls button:has(i:text-is("settings")):visible'), 'open player settings');
			await w.tap(w.page.locator('li:visible').filter({ hasText: /playback speed/i }), 'open Playback speed');
			await w.tap(w.page.locator('li:visible').filter({ hasText: /^\s*speed\s*1\.5x/i }), 'pick 1.5x');
			const rate = await w.page.evaluate(() => document.querySelector('video')?.playbackRate);
			if (Math.abs(rate - 1.5) > 0.01) throw new Error(`rate is ${rate}`);
		}
	},
	6: {
		name: 'Add to a playlist / Watch later',
		async run(w, ui) {
			await goto(w.page, '/watch/vid00000000', 2000);
			if (isUi(ui, 'classic')) {
				await w.tap(w.page.locator('button:has(i:text-is("add")):visible').filter({ hasNot: w.page.locator('[aria-label*="delay" i]') }).last(), 'tap +');
				await w.tap(w.page.getByText(/^Watch later$/).locator('visible=true').last(), 'pick Watch later');
			} else {
				await w.tap(w.page.getByRole('button', { name: /save|add to playlist/i }).first(), 'tap Save');
				await w.tap(w.page.getByRole('menuitemcheckbox', { name: /watch later/i }), 'pick Watch later');
			}
		}
	},
	7: {
		name: 'Resume a video from History',
		async run(w, ui) {
			await goto(w.page, '/subscriptions');
			await w.seedHistory();
			if (isUi(ui, 'classic')) await w.tap(w.page.locator('a:has-text("History"):visible').first(), 'open History');
			else await openNav(w, /history/i);
			await w.page.waitForURL(/\/history/, { timeout: WAIT });
			await waitPage(w.page, 900);
			await w.tap(watchLink(w.page), 'tap a history entry');
			await w.page.waitForURL(/\/watch\//, { timeout: WAIT });
		}
	},
	8: {
		name: 'Share a video link',
		async run(w, ui) {
			await goto(w.page, '/watch/vid00000000', 1800);
			if (isUi(ui, 'classic')) {
				await w.tap(w.page.locator('button:has(i:text-is("share")):visible'), 'tap Share');
				await w.tap(w.page.locator('menu.active li, .menu.active li, [role=menu] li, menu li').filter({ hasText: /youtube link|copy/i }).first(), 'Copy link');
			} else {
				await w.tap(w.page.getByRole('button', { name: /^share$/i }).first(), 'tap Share');
				await w.tap(w.page.getByRole('menuitem').filter({ hasText: /youtube/i }).first(), 'Copy YouTube link');
			}
		}
	},
	9: {
		name: 'Cast to the TV / open the remote',
		backend: true,
		async run(w, ui) {
			await goto(w.page, '/', 1200);
			await T(800);
			await spaGo(w.page, '/watch/vid00000000');
			await waitPage(w.page, 2200);
			if (isUi(ui, 'classic')) {
				await w.tap(w.page.locator('[data-testid="old-remote"]'), 'open the remote');
				await w.tap(w.page.locator('#dialog-remote').getByText(/living room tv/i).first(), 'pick the TV');
			} else {
				await w.tap(w.page.getByTestId('play-on-tv'), 'tap Play on TV');
				await w.tap(w.page.getByText(/living room tv/i).first(), 'pick the TV');
			}
		}
	},
	10: {
		name: 'Switch profile',
		profiles: true,
		async run(w, ui) {
			await goto(w.page, '/subscriptions');
			// A profile picker shown at launch is not part of this task: dismiss it first.
			if (await w.page.getByRole('dialog').filter({ hasText: /luca/ }).count()) {
				w.note('the profile picker is shown at launch with two profiles');
				await w.page.keyboard.press('Escape');
				await T(400);
			}
			if (isUi(ui, 'classic')) {
				await w.tap(w.page.getByRole('button', { name: /^settings$/i }).first(), 'open Settings');
				const sections = w.page.locator('button[data-ui="#tab-menu"]:visible');
				if (await sections.count()) await w.tap(sections, 'open the settings sections list');
				await w.tap(w.page.locator('li:visible', { hasText: /Profiles\s*$/ }).or(w.page.locator('button:visible', { hasText: /^\s*group\s*Profiles\s*$/ })).first(), 'open Profiles');
				await w.tap(w.page.getByText(/^luca$/).last(), 'pick luca');
			} else {
				await w.tap(w.page.locator('button[aria-label="Profiles"]:visible, button:has-text("You"):visible').first(), 'open the profile menu');
				await w.tap(w.page.getByText(/^luca$/).last(), 'pick luca');
			}
			await w.page.waitForLoadState('load').catch(() => {});
			await T(2500);
			if (args.debug !== undefined) await w.page.screenshot({ path: path.join(out, `after-switch-${ui}.png`) }).catch(() => {});
			const active = await w.page.evaluate(() => localStorage.getItem('activeProfile'));
			if (!/p3/.test(active ?? '')) throw new Error(`active profile is ${active}`);
		}
	},
	11: {
		name: 'Enable Hide Shorts',
		async run(w, ui) {
			await goto(w.page, '/subscriptions');
			if (isUi(ui, 'classic')) {
				await w.tap(w.page.getByRole('button', { name: /^settings$/i }).first(), 'open Settings');
				await w.tap(w.page.locator('label.switch:near(:text("Hide shorts"))').first(), 'toggle Hide shorts');
			} else {
				await w.tap(w.page.locator('button[aria-label="Profiles"]:visible, button:has-text("You"):visible').first(), 'open the profile menu');
				await w.tap(w.page.getByText(/^Settings$/).first(), 'open Settings');
				await w.tap(w.page.getByText(/^Interface$/).first(), 'open Interface');
				await w.tap(w.page.getByRole('switch', { name: /hide shorts/i }), 'toggle Hide shorts');
			}
			await T(300);
			const on = await w.page.evaluate(() => localStorage.getItem('hideShorts'));
			if (on !== 'true') throw new Error(`hideShorts is ${on}`);
		}
	}
};

async function spaGo(page, target) {
	await page.evaluate((to) => {
		const link = document.createElement('a');
		link.href = to;
		document.body.append(link);
		link.click();
	}, target);
}

async function inView(locator) {
	const box = await locator.first().boundingBox().catch(() => null);
	if (!box) return false;
	const vh = await locator.first().evaluate(() => window.innerHeight);
	return box.y >= 0 && box.y + box.height <= vh;
}

async function openNav(w, name) {
	const phone = w.env.w < 768;
	if (phone) {
		await w.tap(w.page.getByRole('link', { name }).first(), `tap ${name} tab`);
		return;
	}
	await w.tap(w.page.getByRole('link', { name }).first(), `tap ${name}`);
}

// --------------------------------------------------------------------- run

async function launch(engineName) {
	const engine = engineName === 'webkit' ? webkit : chromium;
	const executablePath =
		engineName === 'chromium' ? process.env.PLAYWRIGHT_CHROMIUM : process.env.PLAYWRIGHT_WEBKIT;
	return engine.launch(executablePath ? { executablePath } : {});
}

async function newPage(browser, engineName, envName, ui, task) {
	const env = ENVS[envName];
	const context = await browser.newContext({
		...(env.device && !(engineName === 'webkit' && env.device === 'Pixel 7') ? devices[engineName === 'webkit' && env.device === 'Pixel 7' ? 'iPhone 14' : env.device] : {}),
		viewport: { width: env.w, height: env.h },
		hasTouch: env.touch,
		locale: 'en-US',
		permissions: engineName === 'chromium' ? ['clipboard-read', 'clipboard-write'] : []
	});
	const entries = storageFor();
	entries.newInterface = serialize(ui === 'new');
	if (task.profiles) {
		entries.profiles = serialize(PROFILES);
		entries.activeProfile = serialize('1');
	}
	if (task.backend) {
		entries.materialiousBackendUrl = serialize('http://mock.backend');
		entries.rawMasterKey = serialize('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
		entries.materialiousAuthToken = serialize('mock-session');
		entries.authToken = serialize({ username: 'anna', token: 'mock-token', instance: 'http://mock.invidious' });
	}
	await context.addInitScript(
		(data) => {
			for (const [key, value] of Object.entries(data)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
			sessionStorage.setItem('picked', '1');
		},
		entries
	);
	const page = await context.newPage();
	if (engineName === 'webkit')
		await page.addInitScript(() => {
			delete window.MediaSource;
			delete window.ManagedMediaSource;
			delete window.WebKitMediaSource;
		});
	await mockApi(page, new Set());
	await mockBackend(page, {});
	if (task.backend) {
		await page.route(/mock\.backend/, async (route, request) => {
			const url = decodeURIComponent(request.url());
			const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
			if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
			if (args.verbose !== undefined) console.log('backend', request.method(), url.slice(0, 140));
			if (/\/api\/user\/remote\/receivers/.test(url))
				return route.fulfill({
					status: 200,
					contentType: 'application/json',
					headers,
					body: JSON.stringify({ receivers: [{ id: 'tv1', name: 'Living room TV', own: true, nowPlaying: null }] })
				});
			if (/\/api\/user\/remote\/session\//.test(url) && request.method() === 'GET')
				return route.fulfill({ status: 200, contentType: 'text/event-stream', headers, body: ': ok\n\n' });
			if (/\/api\/user\/remote\//.test(url))
				return route.fulfill({ status: 202, contentType: 'application/json', headers, body: '{}' });
			return route.fallback();
		});
	}
	return { context, page, env };
}

async function runTask(browser, engineName, envName, ui, id) {
	const task = TASKS[id];
	const { context, page, env } = await newPage(browser, engineName, envName, ui, task);
	const w = new Walk(page, env, `${id} ${task.name}`);
	w.engine = engineName;
	w.seedHistory = async () => {
		await page.evaluate(async () => {
			const { localDb } = await import('/src/lib/dexie.ts');
			await localDb.watchHistory.clear();
			await localDb.watchHistory.bulkPut(
				Array.from({ length: 6 }, (_, i) => ({
					type: 'historyVideo',
					id: `h${i}`,
					videoId: `vid${String(i).padStart(8, '0')}`,
					title: ['Risotto', 'Alps', 'Lofi'][i % 3],
					author: 'Anna Rossi Cooking',
					authorId: 'UC_anna',
					lengthSeconds: 600,
					progress: 120 + i * 15,
					watched: new Date(Date.now() - i * 3600_000),
					thumbnail: `http://mock.invidious/vi/vid${String(i).padStart(8, '0')}/mqdefault.jpg`
				}))
			);
		});
	};
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	const result = { env: envName, engine: engineName, ui, task: id, title: task.name };
	try {
		if (task.player && engineName === 'webkit') {
			result.status = 'n/a';
			result.note = 'headless WebKit has no media pipeline';
			return result;
		}
		await task.run(w, ui);
		result.status = 'ok';
	} catch (error) {
		result.status = 'fail';
		result.error = String(error.message).split('\n')[0].slice(0, 160);
		if (args.debug !== undefined) {
			mkdirSync(out, { recursive: true });
			await page.screenshot({ path: path.join(out, `fail-${engineName}-${envName}-${ui}-${id}.png`) }).catch(() => {});
		}
	}
	result.steps = w.steps;
	result.ms = Date.now() - w.started - w.idle;
	result.trail = w.trail;
	result.small = w.small;
	result.notes = w.notes;
	if (errors.length) result.pageErrors = [...new Set(errors)].slice(0, 2);
	await context.close();
	return result;
}

async function main() {
	const envs = (args.envs ?? Object.keys(ENVS).join(',')).split(',');
	const uis = (args.ui ?? 'classic,new').split(',');
	const engines = (args.engines ?? 'chromium').split(',');
	const ids = (args.tasks ?? Object.keys(TASKS).join(',')).split(',');
	mkdirSync(out, { recursive: true });
	const all = [];
	for (const engineName of engines) {
		const browser = await launch(engineName);
		for (const envName of envs) {
			if (engineName === 'webkit' && !envName.startsWith('ipad')) continue;
			for (const ui of uis)
				for (const id of ids) {
					const r = await runTask(browser, engineName, envName, ui, id);
					all.push(r);
					console.log(JSON.stringify(r));
				}
		}
		await browser.close();
	}
	writeFileSync(path.join(out, 'walk-results.json'), JSON.stringify(all, null, 2));
}

export { ENVS, TASKS, Walk };
await main();
