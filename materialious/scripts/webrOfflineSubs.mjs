// Subscriptions with no network: the page that loaded once opens again from the account's saved feed,
// and a pull to refresh or the next page with the feed down leaves the list as it was (no error, no
// uncaught rejection) and loads again when the connection returns.
//
//   npx vite build && node scripts/webrOfflineSubs.mjs [--build build] [--out /tmp/webr/shots]
import { args, T, file, launch, open, print, waitPage } from './webrHarness.mjs';
import { serveBuild } from './webrStatic.mjs';

const { base, close } = await serveBuild(args.build ?? 'build', 5615);

const now = Math.floor(Date.now() / 1000);
const videos = Array.from({ length: 12 }, (_, i) => ({
	type: 'video',
	videoId: `of${String(i).padStart(9, '0')}`,
	title: `Saved upload ${i}`,
	author: `Channel ${i % 3}`,
	authorId: `UC_of${i % 3}`,
	authorUrl: `/channel/UC_of${i % 3}`,
	authorThumbnails: [],
	videoThumbnails: [],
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
}));

let down = false;
let feedCalls = [];
const feed = (href) => {
	if (down) throw new Error('feed unreachable');
	return { notifications: [], videos: href.includes('page=1') ? videos : [] };
};
const browser = await launch();
const { page, context, errors } = await open(browser, 'phone', {
	routes: {
		'auth/feed': (href) => {
			feedCalls.push(href.match(/page=(\d+)/)?.[1]);
			return down ? new Promise(() => {}) : feed(href);
		},
		'auth/subscriptions': [{ author: 'Channel 0', authorId: 'UC_of0' }]
	}
});
// A dead connection answers every feed call with a failure.
await page.route(
	(url) => decodeURIComponent(url.href).includes('/api/v1/auth/feed'),
	(route) => (down ? route.abort('internetdisconnected') : route.fallback())
);

const count = () => page.getByText(/Saved upload/).count();
await page.goto(`${base}/subscriptions`, { waitUntil: 'load' });
await waitPage(page, 3500);
await page.getByRole('tab', { name: 'Videos' }).click();
await T(1500);
print({ check: 'online', cards: await count() });
await page.screenshot({ path: file('phone', 'offsubs-online') });

down = true;
await T(500);
await page.goto(`${base}/subscriptions`, { waitUntil: 'load' });
await waitPage(page, 3500);
await page.getByRole('tab', { name: 'Videos' }).click();
await T(1500);
print({
	check: 'offline',
	cards: await count(),
	error: await page.getByText(/error|500/i).count()
});
await page.screenshot({ path: file('phone', 'offsubs-offline') });

async function drag(from, to) {
	const client = await context.newCDPSession(page);
	await client.send('Input.dispatchTouchEvent', {
		type: 'touchStart',
		touchPoints: [{ x: 200, y: from }]
	});
	for (let i = 1; i <= 14; i++) {
		await client.send('Input.dispatchTouchEvent', {
			type: 'touchMove',
			touchPoints: [{ x: 200, y: from + ((to - from) * i) / 14 }]
		});
		await T(16);
	}
	await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

// Offline, on the saved page: a full pull and the end of the list must not break anything.
feedCalls = [];
await drag(150, 620);
await T(2500);
print({
	check: 'offline-pull',
	cards: await count(),
	feedCalls: feedCalls.length,
	errors: errors.length,
	errorText: errors.slice(0, 2)
});
await page.evaluate(() => {
	const area = [...document.querySelectorAll('*')].find(
		(el) =>
			['auto', 'scroll'].includes(getComputedStyle(el).overflowY) &&
			el.scrollHeight > el.clientHeight
	);
	area?.scrollTo(0, area.scrollHeight);
});
await T(2500);
print({
	check: 'offline-load-more',
	cards: await count(),
	feedCalls: feedCalls.join(','),
	errors: errors.length,
	errorText: errors.slice(0, 2)
});
await page.screenshot({ path: file('phone', 'offsubs-offline-more') });

// Back online: the next page is asked for again.
down = false;
feedCalls = [];
await page.evaluate(() => window.dispatchEvent(new Event('online')));
await T(2500);
print({
	check: 'back-online',
	feedCalls: feedCalls.join(','),
	cards: await count(),
	errors: errors.length
});

await context.close();
await browser.close();
close();
process.exit(0);
