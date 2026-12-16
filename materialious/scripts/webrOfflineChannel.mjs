// A channel with no network: a channel opened once opens again from the account's saved first page
// (header and videos), and so do the Shorts, Live and Playlists tabs opened before. One never opened
// shows the error page as before.
//
//   npx vite build && node scripts/webrOfflineChannel.mjs [--build build] [--out /tmp/webr/shots]
import { args, T, file, launch, open, print, waitPage } from './webrHarness.mjs';
import { serveBuild } from './webrStatic.mjs';

const { base, close } = await serveBuild(args.build ?? 'build', 5616);
const browser = await launch();
const { page, context, errors } = await open(browser, 'phone');

let down = false;
await page.route(
	(url) => /\/api\/v1\/(channels|search)/.test(decodeURIComponent(url.href)),
	(route) => (down ? route.abort('internetdisconnected') : route.fallback())
);
const shown = async () => ({
	header: await page.getByText('Anna Rossi Cooking').count(),
	cards: await page.getByText('How to cook a perfect risotto').count(),
	errorPage: await page.getByText(/500|error/i).count()
});

await page.goto(`${base}/channel/UC_anna`, { waitUntil: 'load' });
await waitPage(page, 3500);
await T(1500);
print({ check: 'online', ...(await shown()) });
await page.screenshot({ path: file('phone', 'offchannel-online') });

// Each of the other tabs, opened once online.
const tabs = {
	shorts: 'a[href*="/watch/"]',
	streams: 'a[href*="/watch/"]',
	playlists: 'a[href*="/playlist/"]'
};
const tabLabel = { shorts: /^Shorts$/, streams: /^Live$/, playlists: /^Playlists$/ };
const cardsOf = async (tab) =>
	page.locator(`main ${tabs[tab]}, [data-newui-content] ${tabs[tab]}`).count();
const openTab = async (tab) => {
	await page.getByRole('tab', { name: tabLabel[tab] }).click();
	await T(1500);
	// The tab stays selected only when its page loaded or came from the saved copy.
	const selected = await page.getByRole('tab', { selected: true }).textContent();
	return `${await cardsOf(tab)} ${selected.trim()}`;
};
const onlineCards = {};
for (const tab of Object.keys(tabs)) onlineCards[tab] = await openTab(tab);
print({ check: 'online-tabs', onlineCards });

down = true;
await page.goto(`${base}/channel/UC_anna`, { waitUntil: 'load' });
await waitPage(page, 3500);
await T(1500);
print({ check: 'offline-opened-before', ...(await shown()), errors: errors.length });
await page.screenshot({ path: file('phone', 'offchannel-offline') });

const offlineCards = {};
for (const tab of Object.keys(tabs)) offlineCards[tab] = await openTab(tab);
print({ check: 'offline-tabs', offlineCards, errors: errors.length });
await page.screenshot({ path: file('phone', 'offchannel-offline-tab') });

await page.goto(`${base}/channel/UC_never`, { waitUntil: 'load' });
await waitPage(page, 3500);
await T(1500);
print({ check: 'offline-never-opened', ...(await shown()) });
await page.screenshot({ path: file('phone', 'offchannel-never') });

await context.close();
await browser.close();
close();
process.exit(0);
