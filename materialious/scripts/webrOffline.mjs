// The installed web app's offline shell (src/sw.ts): the worker installs and takes over, the shell
// starts with no network, the network coming back recovers, and an update takes over at once.
//
//   node scripts/webrOffline.mjs --build /tmp/webr/build-r3 --out /tmp/webr/shots
import { cpSync, appendFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { mockApi, mockBackend } from './newuiShots.mjs';
import { T, args, file, launch, open, print, waitPage } from './webrHarness.mjs';
import { serveBuild } from './webrStatic.mjs';

const buildDir = args.build ?? '/tmp/webr/build-r3';
const copy = mkdtempSync(path.join(tmpdir(), 'webr-offline-'));
cpSync(buildDir, copy, { recursive: true });
const { base, close } = await serveBuild(copy, Number(args.port ?? 5615));
globalThis.__base = base;

const feed = { notifications: [], videos: [] };
const routes = { 'auth/feed': feed, 'auth/subscriptions': [], popular: [], trending: [] };
const browser = await launch();
const { page, context, errors } = await open(browser, 'phone', { routes });
// Requests the worker makes are seen by the context only.
await mockApi(context, new Set());
await mockBackend(context, {});
let down = false;
const gate = (route) => (down ? route.abort('internetdisconnected') : route.fallback());
await context.route('**/*', gate);
await page.route('**/*', gate);

const state = () =>
	page.evaluate(async () => {
		const registration = await navigator.serviceWorker.getRegistration();
		const names = await caches.keys();
		const sizes = {};
		for (const name of names) sizes[name] = (await (await caches.open(name)).keys()).length;
		return {
			active: registration?.active?.state ?? null,
			waiting: registration?.waiting?.state ?? null,
			controlled: !!navigator.serviceWorker.controller,
			caches: sizes
		};
	});
const shellUp = () =>
	page
		.getByRole('link', { name: 'Home' })
		.first()
		.waitFor({ timeout: 8000 })
		.then(() => true)
		.catch(() => false);

await page.goto(`${base}/`, { waitUntil: 'load' });
await waitPage(page, 4000);
await page
	.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 })
	.catch(() => {});
await T(3000);
print({ check: 'installed', ...(await state()) });
// A second visit: the worker serves, the thumbnails and chunks are kept.
await page.reload({ waitUntil: 'load' });
await waitPage(page, 3000);
print({ check: 'second-visit', ...(await state()) });
await page.screenshot({ path: file('phone', 'offline-online') });

down = true;
await context.setOffline(true);
await T(500);
await page
	.reload({ waitUntil: 'load' })
	.catch((error) => print({ reloadError: String(error).slice(0, 120) }));
await waitPage(page, 3500);
print({
	check: 'offline-reload',
	shell: await shellUp(),
	toast: await page.getByText('Offline', { exact: true }).count(),
	title: await page.title(),
	errors: errors.slice(0, 3)
});
await page.screenshot({ path: file('phone', 'offline-reload') });
// A fresh navigation to another page is the shell too.
await page
	.goto(`${base}/library`, { waitUntil: 'load' })
	.catch((error) => print({ gotoError: String(error).slice(0, 120) }));
await waitPage(page, 3000);
print({ check: 'offline-library', shell: await shellUp(), url: page.url() });
await page.screenshot({ path: file('phone', 'offline-library') });

down = false;
await context.setOffline(false);
await T(500);
await page.goto(`${base}/`, { waitUntil: 'load' });
await waitPage(page, 3500);
print({
	check: 'recovered',
	shell: await shellUp(),
	toast: await page.getByText('Offline', { exact: true }).count()
});
await page.screenshot({ path: file('phone', 'offline-recovered') });

// An update: the next worker takes over at once, and the page keeps working.
appendFileSync(path.join(copy, 'sw.js'), '\n// update\n');
const before = await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL);
const swap = await page.evaluate(async () => {
	const registration = await navigator.serviceWorker.getRegistration();
	await registration.update();
	await new Promise((resolve) => setTimeout(resolve, 2500));
	return {
		active: registration.active?.state,
		waiting: registration.waiting?.state ?? null,
		installing: registration.installing?.state ?? null
	};
});
await page.goto(`${base}/library`, { waitUntil: 'load' });
await waitPage(page, 2500);
print({ check: 'update', before, swap, shell: await shellUp(), after: await state() });

await browser.close();
close();
process.exit(0);
