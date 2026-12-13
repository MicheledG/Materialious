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
// A closing menu holds the page's pointer events for a moment.
const unlock = (page) =>
	page
		.waitForFunction(() => document.body.style.pointerEvents !== 'none', null, { timeout: 5000 })
		.catch(() => {});

const ENVS = {
	phone: { w: 390, h: 844, touch: true, device: 'Pixel 7' },
	ipadP: { w: 834, h: 1194, touch: true, device: 'iPad Pro 11' },
	ipadL: { w: 1194, h: 834, touch: true, device: 'iPad Pro 11' },
	d1440: { w: 1440, h: 900, touch: false }
};
const envs = (args.envs ?? 'phone,ipadP,ipadL,d1440').split(',');

const MOCK = 'http://mock.invidious';
const now = Math.floor(Date.now() / 1000);
const channelNames = [
	'DAZN Football',
	...Array.from({ length: 29 }, (_, i) => `Channel ${String(i + 1).padStart(2, '0')}`)
];
// DAZN uploads constantly: 16 of the first 24 videos of the feed are theirs.
const feedVideo = (i, authorIndex, ageHours) => ({
	type: 'video',
	videoId: `fy${String(i).padStart(8, '0')}`,
	title:
		authorIndex === 0 ? `Match highlights ${i}` : `Video ${i} from ${channelNames[authorIndex]}`,
	author: channelNames[authorIndex],
	authorId: `UC_fy${authorIndex}`,
	authorUrl: `/channel/UC_fy${authorIndex}`,
	authorVerified: false,
	authorThumbnails: [{ url: `${MOCK}/ggpht/UC_fy${authorIndex}`, width: 100, height: 100 }],
	videoThumbnails: [
		{ quality: 'medium', url: `${MOCK}/vi/fy${i}/mqdefault.jpg`, width: 320, height: 180 }
	],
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
	const entries = {
		...storageFor(),
		newInterface: serialize(true),
		defaultPage: serialize('/'),
		...(extra.entries ?? {})
	};
	await context.addInitScript((data) => {
		for (const [key, value] of Object.entries(data))
			if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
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
			(url) =>
				decodeURIComponent(url.href).replace(/\?.*/, '').endsWith(`mock.invidious/api/v1/${api}`),
			(route) =>
				respond(
					typeof data === 'function' ? data(decodeURIComponent(route.request().url())) : data
				)(route)
		);
	await on('auth/feed', (href) => ({
		notifications: [],
		videos: href.includes('page=1') ? feed : []
	}));
	await on('popular', recs);
	await on(
		'auth/subscriptions',
		channelNames.map((author, i) => ({ author, authorId: `UC_fy${i}` }))
	);
	return { context, page, env, errors };
}

const file = (env, what) => path.join(out, `${env}-${what}.png`);
const print = (line) => console.log(JSON.stringify(line));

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
const browser = await chromium.launch({ executablePath });

for (const envName of envs) {
	// Home.
	{
		const { context, page, env, errors } = await open(browser, envName);
		await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
		await waitPage(page, 3500);
		const cardTitles = () =>
			page
				.locator('[data-slot="feed"] a[href*="/watch/"] [data-slot="card-title"]')
				.allInnerTexts();
		const titles = await cardTitles();
		const first20 = titles.slice(0, 20);
		const dazn = first20.filter((t) => t.startsWith('Match')).length;
		const chips = await page
			.locator('[data-slot="feed"] [data-slot="toggle-group-item"]')
			.allInnerTexts();
		const shelves = await page.locator('[data-slot="feed"] section h2').allInnerTexts();
		print({
			env: envName,
			check: 'home',
			cards: titles.length,
			daznInFirst20: dazn,
			chips,
			shelves,
			errors
		});
		const nav = await page.evaluate(() => {
			const root =
				document.querySelector('[role="navigation"]') ??
				document.querySelector('[data-slot="sidebar"]');
			const labels = [...(root?.querySelectorAll('a, button') ?? [])]
				.filter((e) => e.getBoundingClientRect().width)
				.map((e) => e.textContent.trim())
				.filter(Boolean);
			const active = [...document.querySelectorAll('[data-active="true"], a.text-primary')].map(
				(e) => e.textContent.trim()
			);
			return { labels, active };
		});
		print({ env: envName, check: 'nav', ...nav });
		if (envName === 'phone') {
			await page.getByRole('button', { name: 'You' }).click();
			await T(500);
			const you = await page.locator('[role="menuitem"]').allInnerTexts();
			print({ env: envName, check: 'you-menu', items: you });
			await page.screenshot({ path: file(envName, 'you-menu') });
			await page.keyboard.press('Escape');
			await T(500);
		}
		await page.screenshot({ path: file(envName, 'home') });

		// The card menu.
		const menu = page.locator('[data-slot="feed"] button[aria-label^="More"]').first();
		await menu.scrollIntoViewIfNeeded();
		await menu.click();
		await T(400);
		const items = await page.locator('[data-slot="dropdown-menu-item"]').allInnerTexts();
		const heights = await page
			.locator('[data-slot="dropdown-menu-item"]')
			.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
		print({
			env: envName,
			check: 'menu',
			items,
			minHeight: Math.min(...heights),
			touch: env.touch
		});
		await page.screenshot({ path: file(envName, 'home-menu') });

		// Why this video.
		await page.getByRole('menuitem', { name: 'Why this video' }).click();
		await T(500);
		const why = await page
			.locator('[data-sonner-toast], [role="dialog"], [role="status"]')
			.first()
			.innerText()
			.catch(() => '');
		print({ env: envName, check: 'why', text: why.replace(/\n/g, ' | ') });
		await page.screenshot({ path: file(envName, 'home-why') });
		await page.keyboard.press('Escape');
		await T(300);

		// Not interested: the video goes, an Undo toast comes, Undo brings it back.
		await unlock(page);
		await page.locator('[data-slot="feed"] button[aria-label^="More"]').first().click();
		await T(300);
		const countBefore = (await cardTitles()).length;
		await page.getByRole('menuitem', { name: 'Not interested' }).click();
		await T(700);
		print({
			env: envName,
			check: 'not-interested',
			gone: (await cardTitles()).length === countBefore - 1
		});
		await page.screenshot({ path: file(envName, 'home-hidden-toast') });
		await page
			.locator('[data-sonner-toast] button')
			.first()
			.click()
			.catch(() => {});
		await T(500);
		print({ env: envName, check: 'undo', restored: (await cardTitles()).length === countBefore });

		// Show less: the menu entry sets the channel priority.
		await unlock(page);
		await page.locator('[data-slot="feed"] button[aria-label^="More"]').first().click();
		await T(300);
		await page.getByRole('menuitem', { name: 'Show less from this channel' }).click();
		await T(500);
		const prio = await page.evaluate(() =>
			Object.entries(localStorage)
				.filter(([k]) => k.includes('feedProfile'))
				.map(([, v]) => v.length)
		);
		print({ env: envName, check: 'show-less', stored: prio.length > 0 });

		// Don't recommend channel: every video of the channel goes.
		await unlock(page);
		await page.locator('[data-slot="feed"] button[aria-label^="More"]').first().click();
		await T(300);
		await page.getByRole('menuitem', { name: "Don't recommend channel" }).click();
		await T(700);
		const left = await cardTitles();
		print({ env: envName, check: 'hide-channel', cards: left.length });
		await page.screenshot({ path: file(envName, 'home-channel-hidden') });

		// A group from the "+" chip.
		await unlock(page);
		await page.locator('[data-slot="feed"] button[aria-label="New group"]').click();
		await T(500);
		await page.locator('[role="dialog"] input').first().fill('Mix');
		const boxes = page.locator('[role="dialog"] [role="checkbox"]');
		await boxes.nth(1).click();
		await boxes.nth(2).click();
		await page.screenshot({ path: file(envName, 'home-group-dialog') });
		await page.locator('[role="dialog"] button[type="submit"]').click();
		await T(1000);
		const groupCards = await cardTitles();
		const chipsAfter = await page
			.locator('[data-slot="feed"] [data-slot="toggle-group-item"]')
			.allInnerTexts();
		print({ env: envName, check: 'group', chips: chipsAfter, cards: groupCards.length });
		await page.screenshot({ path: file(envName, 'home-group') });
		await context.close();
	}
	// Settings, Home feed.
	{
		const { context, page, errors } = await open(browser, envName);
		await page.goto(`${base}/settings?section=homeFeed`, { waitUntil: 'domcontentloaded' });
		await waitPage(page, 2000);
		await page.screenshot({ path: file(envName, 'settings-homefeed') });
		const thumb = page.locator('[data-slot="slider-thumb"]').first();
		await thumb.focus();
		await page.keyboard.press('End');
		await T(300);
		const label = await page.locator('[data-slot="settings-section"] label').first().innerText();
		const input = page.locator('[data-slot="settings-section"] input:not([type="file"])').first();
		await input.fill('chess');
		await input.press('Enter');
		await T(300);
		print({ env: envName, check: 'settings-homefeed', label, errors });
		await page.screenshot({ path: file(envName, 'settings-homefeed-edited') });
		await page.getByRole('button', { name: 'Reset recommendations profile' }).click();
		await T(400);
		const dialog = await page.locator('[role="alertdialog"]').innerText();
		print({ env: envName, check: 'reset-dialog', text: dialog.replace(/\n/g, ' | ') });
		await page.screenshot({ path: file(envName, 'settings-reset') });
		await context.close();
	}
	// Takeout import, with a zip given on the command line. Aggregates only.
	if (args.takeout && envName === 'd1440') {
		const { context, page, errors } = await open(browser, envName);
		await page.goto(`${base}/settings?section=homeFeed`, { waitUntil: 'domcontentloaded' });
		await waitPage(page, 2000);
		const button = page.getByRole('button', { name: 'Import from Google Takeout' });
		print({
			env: envName,
			check: 'import-button',
			visible: await button.isVisible(),
			rawInputVisible: await page.locator('#feed-takeout').isVisible()
		});
		await page.screenshot({ path: file(envName, 'settings-import-button') });
		const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()]);
		await chooser.setFiles(args.takeout);
		await page.locator('[data-testid="takeout-summary"]').waitFor({ timeout: 180000 });
		const lines = [
			(await page.locator('[data-testid="takeout-summary"]').innerText())
				.replace(/[^\d·]+/g, ' ')
				.trim()
		];
		await page.screenshot({ path: file(envName, 'settings-import-summary') });
		await page.getByRole('button', { name: 'Apply' }).click();
		await T(1500);
		const bytes = await page.evaluate(() =>
			Object.entries(localStorage)
				.filter(([k]) => k.includes('feedProfile'))
				.reduce((n, [, v]) => n + v.length, 0)
		);
		print({
			env: envName,
			check: 'takeout-import',
			summaryCounts: lines,
			profileChars: bytes,
			errors
		});
		await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
		await waitPage(page, 3500);
		print({
			env: envName,
			check: 'home-after-import',
			cards: await page.locator('[data-slot="feed"] a[href*="/watch/"]').count(),
			shelves: await page.locator('[data-slot="feed"] section h2').count()
		});
		await page.screenshot({ path: file(envName, 'home-after-import') });
		await context.close();
	}
	// Subscriptions.
	{
		const { context, page, errors } = await open(browser, envName);
		await page.goto(`${base}/subscriptions`, { waitUntil: 'domcontentloaded' });
		await waitPage(page, 2000);
		const tabs = await page.locator('[data-slot="tabs-trigger"]').allInnerTexts();
		const rows = await page.locator('[data-slot="subscription-channels"] li').count();
		const rowH = await page
			.locator('[data-slot="subscription-channels"] li')
			.first()
			.evaluate((e) => Math.round(e.getBoundingClientRect().height));
		const btnH = await page
			.locator('[data-slot="subscription-channels"] li button')
			.first()
			.evaluate((e) => Math.round(e.getBoundingClientRect().height));
		print({ env: envName, check: 'subs-channels', tabs, rows, rowH, btnH, errors });
		await page.screenshot({ path: file(envName, 'subs-channels') });

		await page
			.locator('[data-slot="subscription-channels"] input[type="search"]')
			.first()
			.fill('channel 1');
		await T(300);
		print({
			env: envName,
			check: 'filter',
			rows: await page.locator('[data-slot="subscription-channels"] li').count()
		});
		await page.locator('[data-slot="subscription-channels"] input[type="search"]').first().fill('');
		await page
			.locator('[data-slot="subscription-channels"] [data-slot="select-trigger"]')
			.first()
			.click();
		await T(300);
		await page.getByRole('option', { name: 'Recently active' }).click();
		await T(400);
		const firstNames = await page
			.locator('[data-slot="subscription-channels"] li a span')
			.allInnerTexts();
		print({ env: envName, check: 'sort-recent', first: firstNames.slice(0, 3) });
		await page.screenshot({ path: file(envName, 'subs-recent') });

		// Priority: the dropdown of the first row.
		const prioTrigger = page
			.locator('[data-slot="subscription-channels"] li button[aria-label^="Priority"]')
			.first();
		await prioTrigger.click();
		await T(300);
		const options = await page.locator('[role="menuitemradio"]').allInnerTexts();
		await page.screenshot({ path: file(envName, 'subs-priority') });
		await page.getByRole('menuitemradio', { name: 'More often' }).click();
		await T(400);
		const label = await page.locator('[data-slot="subscription-channels"] li').first().innerText();
		await page.keyboard.press('Escape');
		await T(500);
		print({
			env: envName,
			check: 'priority-closed',
			bodyPointer: await page.evaluate(() => document.body.style.pointerEvents),
			open: await page.locator('[role="menu"]').count()
		});
		print({ env: envName, check: 'priority', options, label: label.replace(/\n/g, ' | ') });
		// Unsubscribe with undo.
		const before = await page.locator('[data-slot="subscription-channels"] li').count();
		const calls = [];
		page.on(
			'request',
			(r) =>
				/auth\/subscriptions\//.test(decodeURIComponent(r.url())) &&
				r.method() !== 'OPTIONS' &&
				calls.push(`${r.method()} ${decodeURIComponent(r.url()).split('/').pop()}`)
		);
		await page.locator('[data-slot="subscription-channels"] li button').last().click();
		await T(600);
		const afterCount = await page.locator('[data-slot="subscription-channels"] li').count();
		await page.screenshot({ path: file(envName, 'subs-unsubscribed') });
		await page
			.locator('[data-sonner-toast] button')
			.first()
			.click()
			.catch(() => {});
		await T(600);
		print({
			env: envName,
			check: 'unsubscribe',
			before,
			afterCount,
			restored: await page.locator('[data-slot="subscription-channels"] li').count(),
			calls
		});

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
		print({
			env: envName,
			check: 'subs-videos',
			cards: await page.locator('[data-slot="feed"] a[href*="/watch/"]').count()
		});
		await page.screenshot({ path: file(envName, 'subs-videos') });
		await context.close();
	}
}
await browser.close();
