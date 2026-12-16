// Subscriptions with no network: the page that loaded once opens again from the account's saved feed.
//
//   node scripts/webrOfflineSubs.mjs --base http://127.0.0.1:5611 --out /tmp/webr/shots
import { T, file, launch, open, print, waitPage, base } from './webrHarness.mjs';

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
const feed = () => {
	if (down) throw new Error('feed unreachable');
	return { notifications: [], videos };
};
const browser = await launch();
const { page, context } = await open(browser, 'phone', {
	routes: {
		'auth/feed': (href) => (down ? new Promise(() => {}) : feed(href)),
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
print({ check: 'offline', cards: await count(), error: await page.getByText(/error|500/i).count() });
await page.screenshot({ path: file('phone', 'offsubs-offline') });

await context.close();
await browser.close();
process.exit(0);
