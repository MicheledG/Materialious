// Home ("For you") and Subscriptions (Channels | Videos) of the new interface on the mocks of
// newuiShots.mjs, at phone, tablet and desktop widths. A feed with one prolific channel shows the
// ranker at work; each check prints one JSON line and writes a PNG.
//
//   node scripts/forYouShots.mjs --base http://127.0.0.1:5497 --out /tmp/foryou/shots [--envs phone,ipadP,ipadL,d1440]
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { serialize } from '@macfja/serializer';
import { chromium, devices, mockApi, mockBackend, storageFor, waitPage } from './newuiShots.mjs';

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
const base = args.base ?? 'http://127.0.0.1:5497';
const out = path.resolve(args.out ?? '/tmp/foryou/shots');
mkdirSync(out, { recursive: true });
const T = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ENVS = {
	phone: { w: 390, h: 844, touch: true, device: 'Pixel 7' },
	ipadP: { w: 834, h: 1194, touch: true, device: 'iPad Pro 11' },
	ipadL: { w: 1194, h: 834, touch: true, device: 'iPad Pro 11' },
	d1440: { w: 1440, h: 900, touch: false }
};
const envs = (args.envs ?? 'phone,ipadP,ipadL,d1440').split(',');

const MOCK = 'http://mock.invidious';
const now = Math.floor(Date.now() / 1000);
const channelNames = ['DAZN Football', ...Array.from({ length: 29 }, (_, i) => `Channel ${String(i + 1).padStart(2, '0')}`)];
// DAZN uploads constantly: 16 of the first 24 videos of the feed are theirs.
const feedVideo = (i, authorIndex, ageHours) => ({
	type: 'video',
	videoId: `fy${String(i).padStart(8, '0')}`,
	title: authorIndex === 0 ? `Match highlights ${i}` : `Video ${i} from ${channelNames[authorIndex]}`,
	author: channelNames[authorIndex],
	authorId: `UC_fy${authorIndex}`,
	authorUrl: `/channel/UC_fy${authorIndex}`,
	authorVerified: false,
	authorThumbnails: [{ url: `${MOCK}/ggpht/UC_fy${authorIndex}`, width: 100, height: 100 }],
	videoThumbnails: [{ quality: 'medium', url: `${MOCK}/vi/fy${i}/mqdefault.jpg`, width: 320, height: 180 }],
	lengthSeconds: 300 + i * 17,
	viewCount: 1000 * (i + 1),
	viewCountText: `${i + 1}K views`,
	published: now - ageHours * 3600,
	publishedText: `${Math.ceil(ageHours / 24)} days ago`,
	description: '',
	descriptionHtml: '',
	liveNow: false,
	premium: false,
	isUpcoming: false
});
const feed = [];
for (let i = 0; i < 16; i++) feed.push(feedVideo(i, 0, 1 + i));
for (let i = 0; i < 29; i++) feed.push(feedVideo(100 + i, i + 1, 3 + i * 2));
feed.sort((a, b) => b.published - a.published);
const recs = Array.from({ length: 18 }, (_, i) => ({
	...feedVideo(200 + i, 1 + ((i * 3) % 29), 0),
	published: undefined,
	title: `Recommended ${i + 1}`,
	videoId: `rc${String(i).padStart(8, '0')}`
}));

async function open(browser, envName, extra = {}) {
	const env = ENVS[envName];
	const context = await browser.newContext({
		...(env.device ? devices[env.device] : {}),
		viewport: { width: env.w, height: env.h },
		hasTouch: env.touch,
		locale: 'en-US'
	});
	const entries = { ...storageFor(), newInterface: serialize(true), defaultPage: serialize('/'), ...(extra.entries ?? {}) };
	await context.addInitScript((data) => {
		for (const [key, value] of Object.entries(data)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
		sessionStorage.setItem('picked', '1');
	}, entries);
	const page = await context.newPage();
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await mockApi(page, new Set());
	await mockBackend(page, {});
	// Preflights stay with the mocks of newuiShots.mjs.
	const respond = (data) => (route) =>
		route.request().method() === 'OPTIONS'
			? route.fallback()
			: route.fulfill({
					status: 200,
					contentType: 'application/json',
					headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
					body: JSON.stringify(data)
				});
	// Behind the dev server's proxy the mock origin is a path segment, encoded.
	const on = (api, data) =>
		page.route(
			(url) => decodeURIComponent(url.href).replace(/\?.*/, '').endsWith(`mock.invidious/api/v1/${api}`),
			(route) => respond(typeof data === 'function' ? data(decodeURIComponent(route.request().url())) : data)(route)
		);
	await on('auth/feed', (href) => ({ notifications: [], videos: href.includes('page=1') ? feed : [] }));
	await on('popular', recs);
	await on('auth/subscriptions', channelNames.map((author, i) => ({ author, authorId: `UC_fy${i}` })));
	return { context, page, env, errors };
}

const file = (env, what) => path.join(out, `${env}-${what}.png`);
const print = (line) => console.log(JSON.stringify(line));

const executablePath =
	process.env.PLAYWRIGHT_CHROMIUM ??
	path.join(homedir(), '.cache/ms-playwright', readdirSync(path.join(homedir(), '.cache/ms-playwright')).filter((n) => n.startsWith('chromium-')).sort().at(-1), 'chrome-linux64/chrome');
const browser = await chromium.launch({ executablePath });

for (const envName of envs) {
	// Home.
	{
		const { context, page, env, errors } = await open(browser, envName);
		await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
		await waitPage(page, 2500);
		const cards = page.locator('[data-slot="feed"] a[href*="/watch/"]');
		const authors = await page.locator('[data-slot="feed"] [data-slot="card-description"]:nth-of-type(1)').allInnerTexts().catch(() => []);
		const count = await cards.count();
		const firstTitles = await page.locator('[data-slot="feed"] a[href*="/watch/"] [data-slot="card-title"]').allInnerTexts();
		const first20 = firstTitles.slice(0, 20);
		const perChannel = {};
		for (const title of first20) {
			const who = title.startsWith('Match') ? 'DAZN' : title.startsWith('Recommended') ? 'rec' : title.replace(/.* from /, '');
			perChannel[who] = (perChannel[who] ?? 0) + 1;
		}
		const dazn = first20.filter((t) => t.startsWith('Match')).length;
		const recPositions = first20.map((t, i) => (t.startsWith('Recommended') ? i : -1)).filter((i) => i >= 0);
		print({ env: envName, check: 'home', cards: count, daznInFirst20: dazn, recPositions, errors, authors: authors.length });
		await page.screenshot({ path: file(envName, 'home') });

		// The card menu.
		const menu = page.locator('[data-slot="feed"] button[aria-label^="More"]').first();
		await menu.scrollIntoViewIfNeeded();
		await menu.click();
		await T(400);
		const items = await page.locator('[data-slot="dropdown-menu-item"]').allInnerTexts();
		const heights = await page.locator('[data-slot="dropdown-menu-item"]').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
		print({ env: envName, check: 'menu', items, heights, minHeight: Math.min(...heights), touch: env.touch });
		await page.screenshot({ path: file(envName, 'home-menu') });

		// Not interested: the video goes, an Undo toast comes, Undo brings it back.
		const firstTitle = (await page.locator('[data-slot="feed"] a[href*="/watch/"] [data-slot="card-title"]').first().innerText()).trim();
		await page.getByRole('menuitem', { name: 'Not interested' }).click();
		await T(700);
		const afterTitle = (await page.locator('[data-slot="feed"] a[href*="/watch/"] [data-slot="card-title"]').first().innerText()).trim();
		const toast = await page.locator('[data-sonner-toast]').first().innerText().catch(() => '');
		print({ env: envName, check: 'not-interested', firstTitle, gone: firstTitle !== afterTitle, toast: toast.replace(/\n/g, ' | ') });
		await page.screenshot({ path: file(envName, 'home-hidden-toast') });
		await page.locator('[data-sonner-toast] button').first().click().catch(() => {});
		await T(500);
		const restored = (await page.locator('[data-slot="feed"] a[href*="/watch/"] [data-slot="card-title"]').first().innerText()).trim();
		print({ env: envName, check: 'undo', restored: restored === firstTitle });

		// Don't recommend channel: every video of the channel goes.
		await page.locator('[data-slot="feed"] button[aria-label^="More"]').first().click();
		await T(300);
		await page.getByRole('menuitem', { name: "Don't recommend channel" }).click();
		await T(700);
		const stored = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.includes('homeHidden'))));
		const left = await page.locator('[data-slot="feed"] a[href*="/watch/"] [data-slot="card-title"]').allInnerTexts();
		print({ env: envName, check: 'hide-channel', daznLeft: left.filter((t) => t.startsWith('Match')).length, stored: Object.keys(stored) });
		await page.screenshot({ path: file(envName, 'home-channel-hidden') });
		await context.close();
	}
	// Subscriptions.
	{
		const { context, page, env, errors } = await open(browser, envName);
		await page.goto(`${base}/subscriptions`, { waitUntil: 'domcontentloaded' });
		await waitPage(page, 2000);
		const tabs = await page.locator('[data-slot="tabs-trigger"]').allInnerTexts();
		const rows = await page.locator('[data-slot="subscription-channels"] li').count();
		const rowH = await page.locator('[data-slot="subscription-channels"] li').first().evaluate((e) => Math.round(e.getBoundingClientRect().height));
		const btnH = await page.locator('[data-slot="subscription-channels"] li button').first().evaluate((e) => Math.round(e.getBoundingClientRect().height));
		print({ env: envName, check: 'subs-channels', tabs, rows, rowH, btnH, errors });
		await page.screenshot({ path: file(envName, 'subs-channels') });

		await page.locator('[data-slot="subscription-channels"] input[type="search"]').first().fill('channel 1');
		await T(300);
		print({ env: envName, check: 'filter', rows: await page.locator('[data-slot="subscription-channels"] li').count() });
		await page.locator('[data-slot="subscription-channels"] input[type="search"]').first().fill('');
		await page.locator('[data-slot="subscription-channels"] [data-slot="select-trigger"]').first().click();
		await T(300);
		await page.getByRole('option', { name: 'Recently active' }).click();
		await T(400);
		const firstNames = await page.locator('[data-slot="subscription-channels"] li a span').allInnerTexts();
		print({ env: envName, check: 'sort-recent', first: firstNames.slice(0, 3) });
		await page.screenshot({ path: file(envName, 'subs-recent') });

		// Unsubscribe with undo.
		const before = await page.locator('[data-slot="subscription-channels"] li').count();
		const calls = [];
		page.on('request', (r) => /auth\/subscriptions\//.test(decodeURIComponent(r.url())) && r.method() !== 'OPTIONS' && calls.push(`${r.method()} ${decodeURIComponent(r.url()).split('/').pop()}`));
		await page.locator('[data-slot="subscription-channels"] li button').first().click();
		await T(600);
		const afterCount = await page.locator('[data-slot="subscription-channels"] li').count();
		await page.screenshot({ path: file(envName, 'subs-unsubscribed') });
		await page.locator('[data-sonner-toast] button').first().click().catch(() => {});
		await T(600);
		print({ env: envName, check: 'unsubscribe', before, afterCount, restored: await page.locator('[data-slot="subscription-channels"] li').count(), calls });

		await page.getByRole('button', { name: 'Add channel' }).click();
		await T(400);
		await page.screenshot({ path: file(envName, 'subs-add') });
		await page.locator('[role="dialog"] input').fill('anna');
		await page.locator('[role="dialog"] button[type="submit"]').click();
		await T(800);
		print({ env: envName, check: 'add-channel', url: page.url().replace(base, '') });

		await page.goto(`${base}/subscriptions`, { waitUntil: 'domcontentloaded' });
		await waitPage(page, 1500);
		await page.getByRole('tab', { name: 'Videos' }).click();
		await T(900);
		print({ env: envName, check: 'subs-videos', cards: await page.locator('[data-slot="feed"] a[href*="/watch/"]').count() });
		await page.screenshot({ path: file(envName, 'subs-videos') });
		await context.close();
	}
}
await browser.close();
