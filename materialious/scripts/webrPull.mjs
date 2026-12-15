// Pull to refresh on a phone: Home and Subscriptions, driven with CDP touch events. A pull past the
// threshold makes a new feed request and shows the spinner; a short pull and a pull that starts
// below the top do nothing.
import { T, base, file, launch, open, print, waitPage } from './webrHarness.mjs';

const MOCK = 'http://mock.invidious';
const now = Math.floor(Date.now() / 1000);
const video = (i) => ({
	type: 'video',
	videoId: `pr${String(i).padStart(9, '0')}`,
	title: `Pull video ${i}`,
	author: 'Anna Rossi Cooking',
	authorId: 'UC_anna',
	authorUrl: '/channel/UC_anna',
	authorThumbnails: [],
	videoThumbnails: [
		{ quality: 'medium', url: `${MOCK}/vi/${i}/mqdefault.jpg`, width: 320, height: 180 }
	],
	lengthSeconds: 300,
	viewCount: 1000,
	viewCountText: '1K views',
	published: now - i * 3600,
	publishedText: `${i} hours ago`,
	description: '',
	descriptionHtml: '',
	liveNow: false,
	premium: false,
	isUpcoming: false
});
const feed = Array.from({ length: 30 }, (_, i) => video(i + 1));
let feedRequests = 0;
const routes = {
	'auth/feed': (href) => {
		if (href.includes('page=1')) feedRequests++;
		return { notifications: [], videos: href.includes('page=1') ? feed : [] };
	},
	'auth/subscriptions': [{ author: 'Anna Rossi Cooking', authorId: 'UC_anna' }],
	popular: []
};

async function drag(client, x, from, to, { hold = 0, steps = 12 } = {}) {
	await client.send('Input.dispatchTouchEvent', {
		type: 'touchStart',
		touchPoints: [{ x, y: from }]
	});
	for (let i = 1; i <= steps; i++) {
		await client.send('Input.dispatchTouchEvent', {
			type: 'touchMove',
			touchPoints: [{ x, y: from + ((to - from) * i) / steps }]
		});
		await T(16);
	}
	await T(hold);
}
const release = (client) =>
	client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

const browser = await launch();
for (const [name, url, prepare] of [
	['home', '/', async () => {}],
	[
		'subscriptions',
		'/subscriptions',
		async (page) => {
			await page.getByRole('tab', { name: 'Videos' }).click();
			await T(600);
		}
	]
]) {
	const { page, context, errors } = await open(browser, 'phone', { routes });
	const client = await context.newCDPSession(page);
	await page.goto(`${base}${url}`, { waitUntil: 'domcontentloaded' });
	await waitPage(page, 3000);
	await prepare(page);
	const requests = () => feedRequests;
	const indicator = () =>
		page.evaluate(() => {
			const el = document.querySelector('[data-slot="pull-refresh"]');
			const spinner = el?.querySelector('svg[role="status"]');
			const content = el?.lastElementChild;
			return { spinner: !!spinner, offset: content?.style.transform ?? '' };
		});

	// A short pull springs back.
	let before = requests();
	await drag(client, 200, 220, 260);
	const shortMid = await indicator();
	await release(client);
	await T(600);
	print({
		page: name,
		check: 'short-pull',
		mid: shortMid,
		newRequests: requests() - before,
		after: await indicator()
	});

	// A full pull refreshes.
	before = requests();
	await drag(client, 200, 220, 470, { hold: 150 });
	const mid = await indicator();
	await page.screenshot({ path: file('phone', `pull-${name}-mid`) });
	await release(client);
	await T(100);
	const during = await indicator();
	await page.screenshot({ path: file('phone', `pull-${name}-refreshing`) });
	await T(1500);
	print({
		page: name,
		check: 'full-pull',
		mid,
		during,
		newRequests: requests() - before,
		after: await indicator(),
		errors
	});

	// Scrolled down: the same drag scrolls back up instead of pulling.
	await page.evaluate(() => {
		for (const el of document.querySelectorAll('div'))
			if (getComputedStyle(el).overflowY === 'auto' && el.scrollHeight > el.clientHeight + 400)
				el.scrollTop = 500;
	});
	await T(300);
	before = requests();
	await drag(client, 200, 220, 470, { hold: 100 });
	const scrolled = await indicator();
	await release(client);
	await T(600);
	print({
		page: name,
		check: 'pull-from-scrolled',
		mid: scrolled,
		newRequests: requests() - before
	});
	await context.close();
}
await browser.close();
