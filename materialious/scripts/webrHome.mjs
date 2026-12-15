// Home: the skeleton shows while the first sources load, then gives way to the cards.
import { T, base, file, launch, open, print } from './webrHarness.mjs';

const MOCK = 'http://mock.invidious';
const now = Math.floor(Date.now() / 1000);
const feed = Array.from({ length: 24 }, (_, i) => ({
	type: 'video',
	videoId: `hm${String(i).padStart(9, '0')}`,
	title: `Home video ${i}`,
	author: `Channel ${i % 5}`,
	authorId: `UC_hm${i % 5}`,
	authorUrl: `/channel/UC_hm${i % 5}`,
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
}));
const slow = (data, ms) => new Promise((resolve) => setTimeout(() => resolve(data), ms));
const routes = {
	'auth/feed': (href) =>
		slow({ notifications: [], videos: href.includes('page=1') ? feed : [] }, 2500),
	'auth/subscriptions': [{ author: 'Channel 0', authorId: 'UC_hm0' }],
	popular: () => slow([], 2500)
};

const browser = await launch();
for (const [envName, scale] of [
	['phone', 1],
	['d1440', 1],
	['phone', 2]
]) {
	const { page, errors } = await open(browser, envName, { routes, scale });
	await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
	await page
		.locator('[data-slot="skeleton"]')
		.first()
		.waitFor({ timeout: 20000 })
		.catch(() => {});
	await T(300);
	const tag = scale === 1 ? envName : `${envName}-200`;
	const skeletons = await page.locator('[data-slot="skeleton"]').count();
	await page.screenshot({ path: file(tag, 'home-skeleton') });
	await T(5000);
	const skeletonsAfter = await page.locator('[data-slot="skeleton"]').count();
	const cards = await page.locator('[data-slot="feed"] a[href*="/watch/"]').count();
	await page.screenshot({ path: file(tag, 'home-loaded') });
	print({ env: tag, check: 'home-skeleton', skeletons, skeletonsAfter, cards, errors });
	await page.context().close();
}
await browser.close();
