// Shell checks of the web rounds: the "?" shortcuts dialog and the new-upload rings of the
// Subscriptions strip (cleared by opening the channel).
import { T, base, file, launch, open, print, waitPage } from './webrHarness.mjs';

const MOCK = 'http://mock.invidious';
const now = Math.floor(Date.now() / 1000);
const channels = ['UC_anna', 'UC_tech', 'UC_nature'].map((id, i) => ({
	author: ['Anna Rossi Cooking', 'Tech Bytes', 'Wild Planet Films'][i],
	authorId: id
}));
const video = (i, ch, ageHours) => ({
	type: 'video',
	videoId: `ws${String(i).padStart(9, '0')}`,
	title: `Upload ${i}`,
	author: ch.author,
	authorId: ch.authorId,
	authorUrl: `/channel/${ch.authorId}`,
	authorThumbnails: [],
	videoThumbnails: [
		{ quality: 'medium', url: `${MOCK}/vi/${i}/mqdefault.jpg`, width: 320, height: 180 }
	],
	lengthSeconds: 300,
	viewCount: 1000,
	viewCountText: '1K views',
	published: now - ageHours * 3600,
	publishedText: `${ageHours} hours ago`,
	description: '',
	descriptionHtml: '',
	liveNow: false,
	premium: false,
	isUpcoming: false
});
const feed = [video(1, channels[0], 2), video(2, channels[1], 5), video(3, channels[2], 300)];
const routes = {
	'auth/feed': (href) => ({ notifications: [], videos: href.includes('page=1') ? feed : [] }),
	'auth/subscriptions': channels
};

const browser = await launch();
// Shortcuts dialog, desktop.
{
	const { page, errors } = await open(browser, 'd1440', { routes });
	await page.goto(`${base}/subscriptions`, { waitUntil: 'domcontentloaded' });
	await waitPage(page, 2500);
	await page.keyboard.press('Shift+?');
	await T(600);
	const dialog = page.locator('[data-slot="dialog-content"]', { hasText: 'Keyboard shortcuts' });
	const rows = await dialog
		.locator('dt')
		.count()
		.catch(() => 0);
	const caps = await dialog
		.locator('kbd')
		.allInnerTexts()
		.catch(() => []);
	print({
		env: 'd1440',
		check: 'shortcuts-open',
		visible: await dialog.isVisible(),
		rows,
		caps: caps.slice(0, 12),
		errors
	});
	await page.screenshot({ path: file('d1440', 'shortcuts') });
	await page.keyboard.press('Escape');
	await T(400);
	print({
		env: 'd1440',
		check: 'shortcuts-close',
		visible: await dialog.isVisible().catch(() => false)
	});
	// Not while typing in a field.
	await page.keyboard.press('/');
	await T(500);
	await page.keyboard.type('a?b');
	await T(300);
	print({
		env: 'd1440',
		check: 'shortcuts-typing',
		visible: await dialog.isVisible().catch(() => false)
	});
	await page.context().close();
}
// The strip rings.
{
	const { page } = await open(browser, 'phone', { routes });
	await page.goto(`${base}/subscriptions`, { waitUntil: 'domcontentloaded' });
	await waitPage(page, 2500);
	await page.getByRole('tab', { name: 'Videos' }).click();
	await T(800);
	const rings = () =>
		page.evaluate(() =>
			[...document.querySelectorAll('[data-slot="feed"] a[href*="/channel/"]')].map((a) => ({
				channel: a.getAttribute('href').split('/').pop(),
				ring: !!a.querySelector('[class*="ring-2"]')
			}))
		);
	print({ env: 'phone', check: 'strip-before', strip: await rings() });
	await page.screenshot({ path: file('phone', 'strip-before') });
	await page.goto(`${base}/channel/UC_anna`, { waitUntil: 'domcontentloaded' });
	await waitPage(page, 2000);
	await page.goto(`${base}/subscriptions`, { waitUntil: 'domcontentloaded' });
	await waitPage(page, 2500);
	await page.getByRole('tab', { name: 'Videos' }).click();
	await T(800);
	print({ env: 'phone', check: 'strip-after', strip: await rings() });
	await page.screenshot({ path: file('phone', 'strip-after') });
	await page.getByRole('tab', { name: 'Channels' }).click();
	await T(500);
	await page.screenshot({ path: file('phone', 'channels-dot') });
	print({
		env: 'phone',
		check: 'channels-dots',
		dots: await page.locator('[data-slot="subscription-channels"] [role="img"]').count()
	});
	await page.context().close();
}
// Install entry: appears with beforeinstallprompt, fires the browser prompt, is gone afterwards.
{
	const { page, errors } = await open(browser, 'd1440', { routes });
	await page.goto(`${base}/subscriptions`, { waitUntil: 'domcontentloaded' });
	await waitPage(page, 2500);
	const menuItems = async () => {
		await page.getByRole('button', { name: 'Profiles' }).click();
		await T(400);
		const items = await page.locator('[role="menuitem"]').allInnerTexts();
		await page.keyboard.press('Escape');
		await T(300);
		return items.map((item) => item.trim());
	};
	const before = await menuItems();
	await page.evaluate(() => {
		window.__prompted = 0;
		const event = new Event('beforeinstallprompt', { cancelable: true });
		event.prompt = async () => {
			window.__prompted++;
		};
		event.userChoice = Promise.resolve({ outcome: 'accepted' });
		window.dispatchEvent(event);
	});
	const offered = await menuItems();
	await page.getByRole('button', { name: 'Profiles' }).click();
	await T(400);
	await page.screenshot({ path: file('d1440', 'install-menu') });
	await page.getByRole('menuitem', { name: 'Install app' }).click();
	await T(500);
	const prompted = await page.evaluate(() => window.__prompted);
	const after = await menuItems();
	print({
		env: 'd1440',
		check: 'install',
		before: before.includes('Install app'),
		offered: offered.includes('Install app'),
		prompted,
		after: after.includes('Install app'),
		keyboardItem: offered.includes('Keyboard shortcuts'),
		errors
	});
	await page.context().close();
}
// 200% text: the dialog, the strip and the description still fit.
{
	const { page } = await open(browser, 'd1440', { routes, scale: 2 });
	await page.goto(`${base}/subscriptions`, { waitUntil: 'domcontentloaded' });
	await waitPage(page, 2500);
	await page.keyboard.press('Shift+?');
	await T(600);
	await page.screenshot({ path: file('d1440-200', 'shortcuts') });
	const box = await page
		.locator('[data-slot="dialog-content"]', { hasText: 'Keyboard shortcuts' })
		.evaluate((e) => ({
			scrollW: e.scrollWidth,
			clientW: e.clientWidth,
			h: e.getBoundingClientRect().height
		}));
	print({ env: 'd1440-200', check: 'shortcuts-fit', ...box, viewportH: 900 });
	await page.context().close();
}
{
	const { page } = await open(browser, 'phone', { routes, scale: 2 });
	await page.goto(`${base}/subscriptions`, { waitUntil: 'domcontentloaded' });
	await waitPage(page, 2500);
	await page.getByRole('tab', { name: 'Videos' }).click();
	await T(800);
	await page.screenshot({ path: file('phone-200', 'strip') });
	await page.goto(`${base}/watch/vid00000000`, { waitUntil: 'domcontentloaded' });
	await waitPage(page, 3500);
	await page
		.getByText(/views ·/)
		.first()
		.click({ timeout: 8000 });
	await T(500);
	await page.screenshot({ path: file('phone-200', 'description') });
	print({
		env: 'phone-200',
		check: 'no-horizontal-scroll',
		overflow: await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
	});
	await page.context().close();
}
await browser.close();
