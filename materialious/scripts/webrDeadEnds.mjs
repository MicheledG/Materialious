// The dead ends of the new interface: a playlist's last video, a video ending in the mini player,
// pages that cannot load, channel tabs after one reached its end, a delete that asks first, a
// locked profile in Settings and the keys under the mini player.
//
//   node scripts/webrDeadEnds.mjs --base http://127.0.0.1:5611 --out ~/.cache/ux/webr
import { serialize } from '@macfja/serializer';
import { T, base, file, launch, open, print, waitPage } from './webrHarness.mjs';

let failures = 0;
function check(name, ok, detail = {}) {
	if (!ok) failures++;
	print({ check: name, ok, ...detail });
}

const browser = await launch();

/** A page of its own for each check; `broken` answers those api paths with a 500. */
async function scenario(name, run, { broken, entries, routes } = {}) {
	const { context, page, errors } = await open(browser, 'd1440', { entries, routes });
	if (broken)
		await page.route(
			(url) => broken.test(decodeURIComponent(url.href)),
			(route) =>
				route.request().method() === 'OPTIONS'
					? route.fallback()
					: route.fulfill({
							status: 500,
							headers: { 'access-control-allow-origin': '*' },
							body: '{}'
						})
		);
	try {
		await run(page);
	} catch (error) {
		check(name, false, { error: error.message.split('\n')[0], errors });
		await page.screenshot({ path: file('d1440', `failed-${name}`) });
	}
	await context.close();
}

const playing = (page) =>
	page.waitForFunction(() => document.querySelector('video')?.currentTime > 0.5, undefined, {
		timeout: 30000
	});
const toEnd = (page) =>
	page.evaluate(() => {
		const video = document.querySelector('video');
		video.currentTime = video.duration - 0.5;
		return video.play();
	});

await scenario('playlist-end', async (page) => {
	await page.goto(`${base}/watch/vid00000006?playlist=PLmock1`);
	await playing(page);
	await toEnd(page);
	await page.locator('[data-slot="end-screen"]').waitFor({ timeout: 15000 });
	await T(7000);
	check('playlist-end', (await page.locator('video').count()) === 1, { url: page.url() });
	await page.keyboard.press('Shift+P');
	await page.waitForURL(/vid00000005/, { timeout: 10000 });
	check('playlist-previous', true);
});

await scenario('mini-ended', async (page) => {
	await page.goto(`${base}/watch/vid00000001?playlist=PLmock1`);
	await playing(page);
	// The video has enough buffered to go on in the mini player.
	await T(3000);
	await page.locator('a[href$="/subscriptions"]').first().click();
	await page.locator('[data-slot="miniplayer"]').waitFor();
	const title = () => page.locator('[data-slot="miniplayer"] a').last().innerText();
	const before = await title();
	// The page keys stay the page's: Space leaves the mini player playing.
	await page.locator('body').click({ position: { x: 700, y: 5 } });
	await page.keyboard.press('Space');
	await T(500);
	check('mini-space', !(await page.evaluate(() => document.querySelector('video').paused)));
	await toEnd(page);
	await T(12000);
	const after = await title();
	check('mini-ended', new URL(page.url()).pathname === '/subscriptions' && after !== before, {
		before,
		after,
		url: page.url()
	});
});

for (const [name, path, broken] of [
	['video', '/watch/vid00000000', /api\/v1\/videos\//],
	['playlist', '/playlist/PLmock1', /api\/v1\/(auth\/)?playlists\//],
	['channel', '/channel/UC_anna', /api\/v1\/channels\//]
]) {
	await scenario(
		`load-error-${name}`,
		async (page) => {
			await page.goto(`${base}${path}`);
			const error = page.locator('[data-slot="load-error"]');
			await error.waitFor({ timeout: 20000 });
			await error.getByRole('button').click();
			await error.waitFor({ timeout: 20000 });
			check(`load-error-${name}`, true);
		},
		{ broken }
	);
}

await scenario(
	'channel-tabs',
	async (page) => {
		const asked = [];
		page.on('request', (request) => asked.push(decodeURIComponent(request.url())));
		await page.goto(`${base}/channel/UC_anna`);
		await waitPage(page, 1500);
		const tab = async (name) => {
			await page.getByRole('tab', { name }).click();
			await waitPage(page, 800);
			await page.evaluate(() => {
				for (const node of document.querySelectorAll('*'))
					if (node.scrollHeight > node.clientHeight) node.scrollTop = node.scrollHeight;
			});
			await waitPage(page, 1500);
		};
		await tab('Playlists');
		asked.length = 0;
		await tab('Videos');
		const more = asked.filter(
			(url) => url.includes('/videos') && url.includes('continuation=next')
		);
		check('channel-tabs', more.length > 0, { asked: more.length });
	},
	{
		routes: {
			'channels/UC_anna/videos': (url) => ({
				videos: Array.from({ length: 12 }, (_, i) => {
					const id = `${url.includes('continuation') ? 'two' : 'one'}${String(i).padStart(8, '0')}`;
					return { type: 'video', videoId: id, title: id, lengthSeconds: 90, videoThumbnails: [] };
				}),
				continuation: 'next'
			}),
			'channels/UC_anna/playlists': { playlists: [] }
		}
	}
);

await scenario('delete-playlist', async (page) => {
	let deleted = 0;
	page.on('request', (request) => request.method() === 'DELETE' && deleted++);
	await page.goto(`${base}/playlists`);
	await page
		.getByRole('button', { name: /^More:/ })
		.first()
		.click();
	await page.getByRole('menuitem', { name: 'Delete' }).click();
	await page.getByRole('alertdialog').waitFor();
	check('delete-playlist-asks', deleted === 0);
	await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
	await T(500);
	check('delete-playlist-cancel', deleted === 0);
});

const profile = (id, label) => ({
	id,
	kind: 'invidious',
	label,
	instance: 'http://mock.invidious',
	username: label,
	addedAt: Number(id)
});
// Profiles are listed in the account settings of a signed-in Materialious account.
await scenario(
	'locked-profile',
	async (page) => {
		// The launch picker has been answered: this is about Settings.
		await page.addInitScript(() => sessionStorage.setItem('newUiChosen', 'true'));
		await page.goto(`${base}/`);
		await waitPage(page, 2500);
		await page.evaluate(() => {
			const link = document.createElement('a');
			link.href = '/settings?section=account';
			document.body.append(link);
			link.click();
		});
		await page.getByRole('button', { name: 'Switch to Bea' }).click({ timeout: 20000 });
		await page.getByRole('dialog').getByText('PIN for Bea').waitFor();
		check('locked-profile', true);
	},
	{
		entries: {
			materialiousBackendUrl: serialize('http://mock.backend'),
			rawMasterKey: serialize('bW9jay1tYXN0ZXIta2V5'),
			materialiousAuthToken: serialize('mock-session'),
			authToken: serialize(null),
			profiles: serialize([profile('1', 'Anna'), profile('2', 'Bea')]),
			profilePins: serialize({ 2: { salt: 'aa', hash: 'bb', iterations: 1 } })
		}
	}
);

await scenario('search-filters', async (page) => {
	await page.goto(`${base}/search/risotto`);
	await waitPage(page, 1500);
	const chip = page.getByRole('radio', { name: 'Channels' });
	await chip.click();
	await page.waitForURL(/type=channel/);
	await waitPage(page, 1000);
	// The page stays mounted: the chip just pressed keeps the focus.
	const focused = await page.evaluate(() => document.activeElement?.textContent?.trim());
	check('search-filter-focus', focused === 'Channels', { focused });
	await page.locator('[data-slot="search"] a[href*="/channel/"]').first().click();
	await page.waitForURL(/\/channel\//);
	await page.goBack();
	await page.waitForURL(/type=channel/);
	await waitPage(page, 1000);
	const state = await page.getByRole('radio', { name: 'Channels' }).getAttribute('data-state');
	check('search-filter-back', state === 'on', { state });
});

await scenario('search-field', async (page) => {
	await page.goto(`${base}/subscriptions`);
	await waitPage(page, 1500);
	const field = page.locator('input[type="search"][readonly]').first();
	await field.focus();
	await T(500);
	check('search-field-focus', (await page.getByRole('dialog').count()) === 0);
	await page.keyboard.press('Enter');
	await page.getByRole('dialog').waitFor();
	await page.keyboard.press('Escape');
	await T(600);
	const back = await field.evaluate((node) => node === document.activeElement);
	check('search-field-return', back && (await page.getByRole('dialog').count()) === 0);
	await page.keyboard.press('Enter');
	await page.getByRole('dialog').locator('input').fill('youtu.be/dQw4w9WgXcQ?t=1m30s');
	await page.keyboard.press('Enter');
	await page.waitForURL(/watch\/dQw4w9WgXcQ\?time=90/, { timeout: 10000 });
	check('search-timed-link', true);
});

await scenario('card-queue', async (page) => {
	await page.goto(`${base}/channel/UC_anna`);
	await waitPage(page, 1500);
	await page
		.getByRole('button', { name: /^More:/ })
		.first()
		.click();
	await page.getByRole('menuitem', { name: 'Add to queue' }).click();
	await page.locator('[data-slot="header-tools"] button').first().click();
	await page
		.getByRole('dialog')
		.getByRole('button', { name: /Remove from queue/ })
		.waitFor();
	check('card-queue', true);
});

{
	const { context, page } = await open(browser, 'phone');
	await page.goto(`${base}/watch/vid00000000`);
	await playing(page);
	await page.getByRole('button', { name: 'Transcript' }).first().click();
	const line = page.getByText('a really simple risotto').first();
	await line.waitFor({ timeout: 15000 }).catch(() => {});
	await T(800);
	const box = await page
		.getByRole('region', { name: 'Transcript' })
		.boundingBox()
		.catch(() => null);
	check('transcript-phone', !!box && box.y >= 0 && box.y < 844, { box });
	await page.screenshot({ path: file('phone', 'transcript') });
	await context.close();
}

await scenario('replies', async (page) => {
	await page.goto(`${base}/watch/vid00000000`);
	await waitPage(page, 2500);
	await page
		.getByRole('button', { name: /3 replies/ })
		.first()
		.click();
	await page.getByRole('button', { name: 'Show more replies' }).first().click({ timeout: 15000 });
	check('replies', true);
});

await scenario(
	'short-error',
	async (page) => {
		await page.goto(`${base}/shorts?v=vid00000100`);
		const retry = page.getByTestId('shorts-pager').getByRole('button', { name: 'Retry' });
		await retry.click({ timeout: 20000 });
		await retry.waitFor({ timeout: 20000 });
		check('short-error', true);
	},
	{ broken: /api\/v1\/videos\// }
);

await browser.close();
process.exitCode = failures ? 1 : 0;
