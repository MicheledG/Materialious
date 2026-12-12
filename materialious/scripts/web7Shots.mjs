// Round 7 scenarios on the mocks of newuiShots.mjs (no request leaves the machine): the Shorts
// shelf on Home, the vertical Shorts player, Watch later in the card menu and the "Resumed at"
// toast, in both interfaces. Each check prints one JSON line and writes a PNG.
//
//   node scripts/web7Shots.mjs --base http://127.0.0.1:5297 --out /tmp/w7/shots
//        [--envs phone,ipadP,ipadL,d1920] [--engines chromium,webkit] [--ui classic,new]
//        [--only shelf,pager,later,resume]
import { mkdirSync } from 'node:fs';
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
const out = path.resolve(args.out ?? '/tmp/w7/shots');
const T = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ENVS = {
	phone: { w: 390, h: 844, touch: true, device: 'Pixel 7' },
	ipadP: { w: 834, h: 1194, touch: true, device: 'iPad Pro 11' },
	ipadL: { w: 1194, h: 834, touch: true, device: 'iPad Pro 11' },
	d1280: { w: 1280, h: 800, touch: false },
	d1920: { w: 1920, h: 1080, touch: false }
};

async function open(browser, engineName, envName, ui, extra = {}) {
	const env = ENVS[envName];
	const context = await browser.newContext({
		...(env.device ? devices[engineName === 'webkit' && env.device === 'Pixel 7' ? 'iPhone 14' : env.device] : {}),
		viewport: { width: env.w, height: env.h },
		hasTouch: env.touch,
		locale: 'en-US'
	});
	const entries = { ...storageFor(), newInterface: serialize(ui === 'new'), ...(extra.entries ?? {}) };
	await context.addInitScript((data) => {
		for (const [key, value] of Object.entries(data)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
		sessionStorage.setItem('picked', '1');
	}, entries);
	const page = await context.newPage();
	if (engineName === 'webkit')
		await page.addInitScript(() => {
			delete window.MediaSource;
			delete window.ManagedMediaSource;
			delete window.WebKitMediaSource;
		});
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await mockApi(page, new Set());
	await mockBackend(page, {});
	return { context, page, env, errors };
}

const name = (engine, env, ui, what) => path.join(out, `${engine}-${env}-${ui}-${what}.png`);

const CHECKS = {
	// The shelf sits under the chips, its cards are portrait and one tap each; Hide Shorts removes it.
	async shelf({ browser, engine, envName, ui }) {
		const { context, page, env } = await open(browser, engine, envName, ui);
		await page.goto(`${base}/subscriptions`, { waitUntil: 'domcontentloaded' });
		await waitPage(page, 1800);
		const shelf = page.locator('[data-slot="shorts-shelf"], .shorts-shelf').first();
		const result = { shelf: await shelf.isVisible().catch(() => false) };
		if (result.shelf) {
			const cards = page.locator('a[href*="/shorts?v="]:visible');
			result.cards = await cards.count();
			const box = await cards.first().boundingBox();
			result.card = box && `${Math.round(box.width)}x${Math.round(box.height)}`;
			result.portrait = !!box && box.height > box.width * 1.5;
			result.sameShortInGrid = await page.locator('a[href*="/watch/vid000001"]').count();
		}
		await page.screenshot({ path: name(engine, envName, ui, 'shelf') });
		await page.evaluate(() => localStorage.setItem('hideShorts', 'true'));
		await page.reload({ waitUntil: 'domcontentloaded' });
		await waitPage(page, 1500);
		result.hiddenWhenHideShorts = !(await page.locator('[data-slot="shorts-shelf"], .shorts-shelf').first().isVisible().catch(() => false));
		await context.close();
		return result;
	},

	// Phone: open from the shelf, one video plays, swipe up for the next, tap to pause.
	async pager({ browser, engine, envName, ui }) {
		const { context, page, env, errors } = await open(browser, engine, envName, ui);
		await page.goto(`${base}/subscriptions`, { waitUntil: 'domcontentloaded' });
		await waitPage(page, 1500);
		await page.locator('a[href*="/shorts?v="]:visible').first().click();
		await page.waitForURL(/\/shorts\?v=/);
		await waitPage(page, 2500);
		const result = {};
		const slides = page.locator('[data-testid="shorts-pager"] .slide');
		result.slides = await slides.count();
		const playing = () => page.evaluate(() => [...document.querySelectorAll('video')].filter((v) => !v.paused && v.currentTime > 0).length);
		const videos = () => page.evaluate(() => document.querySelectorAll('[data-testid="shorts-pager"] video').length);
		result.videos = await videos();
		if (engine === 'chromium') {
			await T(1200);
			result.playing = await playing();
		}
		await page.screenshot({ path: name(engine, envName, ui, 'pager-1') });
		const activeTitle = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="shorts-pager"] .slide')].find((slide) => slide.querySelector('video'))?.getAttribute('aria-label'));
		result.firstClip = await activeTitle();
		// A swipe up: real touch input through the DevTools protocol.
		if (env.touch && engine === 'chromium') {
			const cdp = await context.newCDPSession(page);
			const send = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
			const x = env.w / 2;
			await send('touchStart', x, env.h * 0.75);
			for (let i = 1; i <= 10; i++) {
				await send('touchMove', x, env.h * 0.75 - (env.h * 0.5 * i) / 10);
				await T(16);
			}
			await send('touchEnd', 0, 0);
		} else {
			await page.evaluate(() => document.querySelector('[data-testid="shorts-pager"] .scroller').scrollBy({ top: innerHeight, behavior: 'instant' }));
		}
		await T(1800);
		result.secondClip = await activeTitle();
		result.movedToNext = !!result.secondClip && result.secondClip !== result.firstClip;
		result.videosAfterSwipe = await videos();
		if (engine === 'chromium') result.playingAfterSwipe = await playing();
		await page.screenshot({ path: name(engine, envName, ui, 'pager-2') });
		if (engine === 'chromium') {
			await page.locator('[data-testid="shorts-pager"] .tap').click();
			await T(500);
			result.pausedByTap = await page.evaluate(() => document.querySelector('[data-testid="shorts-pager"] video')?.paused === true);
			await page.screenshot({ path: name(engine, envName, ui, 'pager-paused') });
			await page.locator('[data-testid="shorts-pager"] .tap').click();
			await T(500);
			result.resumedByTap = await page.evaluate(() => document.querySelector('[data-testid="shorts-pager"] video')?.paused === false);
		}
		if (errors.length) result.pageErrors = [...new Set(errors)].slice(0, 2);
		await context.close();
		return result;
	},

	// One tap in the card menu saves to the list called Watch later.
	async later({ browser, engine, envName, ui }) {
		const { context, page, errors } = await open(browser, engine, envName, ui);
		const posts = [];
		context.on('request', (request) => {
			if (request.method() === 'POST' && /playlists\/[^/]+\/videos/.test(decodeURIComponent(request.url()))) posts.push(decodeURIComponent(request.url()).replace(/^.*\/api\/v1/, ''));
		});
		await page.goto(`${base}/subscriptions`, { waitUntil: 'domcontentloaded' });
		await waitPage(page, 1800);
		const result = {};
		if (ui === 'new') {
			await page.getByRole('button', { name: /^more:/i }).first().click();
			result.itemShown = await page.getByRole('menuitem', { name: /^watch later$/i }).isVisible();
			await page.screenshot({ path: name(engine, envName, ui, 'later-menu') });
			await page.getByRole('menuitem', { name: /^watch later$/i }).click();
		} else {
			await page.locator('button:has(i:text-is("more_vert")):visible').first().click();
			result.itemShown = await page.locator('menu.root-menu button:has-text("Watch later")').first().isVisible();
			await page.screenshot({ path: name(engine, envName, ui, 'later-menu') });
			await page.locator('menu.root-menu button:has-text("Watch later")').first().click();
		}
		await T(1200);
		result.posts = posts;
		result.toast = await page.getByText(/saved to watch later/i).first().isVisible().catch(() => false);
		await page.screenshot({ path: name(engine, envName, ui, 'later-toast') });
		if (errors.length) result.pageErrors = [...new Set(errors)].slice(0, 2);
		await context.close();
		return result;
	},

	// A video with saved progress opens there and says so.
	async resume({ browser, engine, envName, ui }) {
		const { context, page, errors } = await open(browser, engine, envName, ui);
		await page.goto(`${base}/subscriptions`, { waitUntil: 'domcontentloaded' });
		await waitPage(page, 1200);
		await page.evaluate(async () => {
			const { localDb } = await import('/src/lib/dexie.ts');
			await localDb.watchHistory.clear();
			await localDb.watchHistory.put({
				type: 'historyVideo',
				id: 'vid00000000',
				videoId: 'vid00000000',
				title: 'Risotto',
				author: 'Anna Rossi Cooking',
				authorId: 'UC_anna',
				lengthSeconds: 120,
				progress: 70,
				watched: new Date(),
				thumbnail: 'http://mock.invidious/vi/vid00000000/mqdefault.jpg'
			});
		});
		await page.goto(`${base}/watch/vid00000000`, { waitUntil: 'domcontentloaded' });
		await waitPage(page, 3000);
		const result = {};
		result.toast = await page.getByText(/resumed at 01:10/i).first().isVisible().catch(() => false);
		result.time = await page.evaluate(() => Math.round(document.querySelector('video')?.currentTime ?? -1));
		await page.screenshot({ path: name(engine, envName, ui, 'resume') });
		if (errors.length) result.pageErrors = [...new Set(errors)].slice(0, 2);
		await context.close();
		return result;
	}
};

async function main() {
	const engines = (args.engines ?? 'chromium').split(',');
	const envs = (args.envs ?? 'phone,ipadP,ipadL,d1920').split(',');
	const uis = (args.ui ?? 'classic,new').split(',');
	const only = (args.only ?? Object.keys(CHECKS).join(',')).split(',');
	mkdirSync(out, { recursive: true });
	for (const engine of engines) {
		const executablePath = engine === 'chromium' ? process.env.PLAYWRIGHT_CHROMIUM : process.env.PLAYWRIGHT_WEBKIT;
		const browser = await (engine === 'webkit' ? webkit : chromium).launch(executablePath ? { executablePath } : {});
		for (const envName of envs) {
			if (engine === 'webkit' && !envName.startsWith('ipad')) continue;
			for (const ui of uis)
				for (const id of only) {
					if (id === 'pager' && ENVS[envName].w > 900 && envName !== 'ipadP') continue;
					let result;
					try {
						result = await CHECKS[id]({ browser, engine, envName, ui });
					} catch (error) {
						result = { error: String(error.message).split('\n')[0].slice(0, 200) };
					}
					console.log(JSON.stringify({ engine, env: envName, ui, check: id, ...result }));
				}
		}
		await browser.close();
	}
}

await main();
