// The dead ends of the new interface: a playlist's last video, a video ending in the mini player,
// pages that cannot load, channel tabs after one reached its end, a delete that asks first, a
// locked profile in Settings, the keys under the mini player, signing out or removing next to a
// locked profile, another video picked while the mini player moves on, typing into the search field
// and a sleep timer ending on the 'Up next' countdown. Then saved profiles: each keeps its own
// settings and searches, the update of an install made before, "Add account", and Home with another
// default page.
//
//   node scripts/webrDeadEnds.mjs --base http://127.0.0.1:5611 --out ~/.cache/ux/webr
import { deserialize, serialize } from '@macfja/serializer';
import sodium from 'libsodium-wrappers-sumo';
import { makePinRecord } from '../src/lib/newui/pin.ts';
import { videoPage } from './newuiShots.mjs';
import { channel } from './tvMock.mjs';
import { T, args, base, file, launch, open, print, waitPage } from './webrHarness.mjs';

let failures = 0;
function check(name, ok, detail = {}) {
	if (!ok) failures++;
	print({ check: name, ok, ...detail });
}

const browser = await launch();

/** A page of its own for each check; `broken` answers those api paths with a 500. */
async function scenario(name, run, { broken, entries, routes, locale } = {}) {
	if (args.only && args.only !== name) return;
	const { context, page, errors } = await open(browser, 'd1440', { entries, routes, locale });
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

{
	// A scheduled video: the placeholder, then the player once the poll finds streams.
	let started = false;
	const startsAt = Math.floor(Date.now() / 1000) + 3600;
	await scenario(
		'upcoming-starts',
		async (page) => {
			await page.clock.install();
			await page.goto(`${base}/watch/vid00000000`);
			await page.getByText('Video will be available').waitFor({ timeout: 20000 });
			await T(1500);
			check('upcoming-placeholder', (await page.locator('video').count()) === 0);
			await page.screenshot({ path: file('d1440', 'upcoming') });
			started = true;
			await page.clock.fastForward(61_000);
			await playing(page);
			check('upcoming-starts', (await page.getByText('Video will be available').count()) === 0);
		},
		{
			routes: {
				'videos/vid00000000': () =>
					started
						? videoPage('vid00000000')
						: {
								...videoPage('vid00000000'),
								isUpcoming: true,
								premiereTimestamp: startsAt,
								dashUrl: ''
							}
			}
		}
	);
}

// A live that ends stays, with its end screen, though autoplay is on.
await scenario(
	'live-ends',
	async (page) => {
		await page.goto(`${base}/watch/vid00000000`);
		await playing(page);
		await T(2000);
		// The test stream is played from its start: far behind its end.
		check('live-behind', (await page.locator('.live.behind').count()) > 0);
		await toEnd(page);
		await page.locator('[data-slot="end-screen"]').waitFor({ timeout: 15000 });
		await T(7000);
		check('live-ends', page.url().includes('vid00000000'), { url: page.url() });
	},
	{
		entries: { autoplayNextByDefault: serialize(true) },
		routes: {
			'videos/vid00000000': () => ({
				...videoPage('vid00000000'),
				liveNow: true,
				lengthSeconds: 0,
				fallbackPatch: 'youtubejs'
			})
		}
	}
);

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

// A page of a list that does not arrive is offered again, and is not taken for the end.
const cards = (prefix, count) =>
	Array.from({ length: count }, (_, i) => {
		const id = `${prefix}${String(i).padStart(8, '0')}`;
		return { type: 'video', videoId: id, title: id, lengthSeconds: 90, videoThumbnails: [] };
	});
const refused = {
	status: 500,
	headers: { 'access-control-allow-origin': '*' },
	body: '{}'
};
const toBottom = (page) =>
	page.evaluate(() => {
		for (const node of document.querySelectorAll('*'))
			if (node.scrollHeight > node.clientHeight) node.scrollTop = node.scrollHeight;
	});
// Home that nothing answers says so and starts over; its end is offered again too.
await scenario('home-unreachable', async (page) => {
	let down = true;
	await page.route(
		(url) => /\/api\/v1\//.test(decodeURIComponent(url.href)),
		(route) =>
			down && route.request().method() !== 'OPTIONS' ? route.fulfill(refused) : route.fallback()
	);
	await page.goto(base);
	const retry = page.getByRole('alert').getByRole('button', { name: 'Retry' });
	await retry.waitFor({ timeout: 15000 });
	await page.screenshot({ path: file('d1440', 'home-unreachable') });
	check('home-unreachable-says-so', (await retry.count()) === 1);
	down = false;
	await retry.click();
	await page.locator('[data-slot=feed] a[href*="/watch/"]').first().waitFor({ timeout: 15000 });
	check('home-unreachable-retry', (await retry.count()) === 0);
	down = true;
	for (let i = 0; i < 12 && (await retry.count()) === 0; i++) {
		await toBottom(page);
		await T(500);
	}
	check('home-end-offers-retry', (await retry.count()) === 1);
	await page.screenshot({ path: file('d1440', 'home-end-retry') });
});

// A list the account could not give is not an empty one: each says so and is asked for again.
await scenario('lists-unreachable', async (page) => {
	let down = true;
	await page.route(
		(url) =>
			/\/api\/v1\/(auth\/(subscriptions|playlists|history)|comments|channels)/.test(
				decodeURIComponent(url.href)
			),
		(route) =>
			down && route.request().method() !== 'OPTIONS' ? route.fulfill(refused) : route.fallback()
	);
	const retry = page.getByRole('button', { name: 'Retry' });
	for (const [name, path, after] of [
		['subscriptions', '/subscriptions', '[data-slot=subscription-channels] li'],
		['shorts', '/shorts?channel=UC_anna', '.slide'],
		['you', '/you', '[data-slot=you] section a[href*="/playlist/"]'],
		['comments', '/watch/vid00000001', '[data-slot=collapsible-trigger]:has-text("comments")']
	]) {
		down = true;
		await page.goto(base + path);
		await retry.first().waitFor({ timeout: 20000 });
		await page.screenshot({ path: file('d1440', `unreachable-${name}`) });
		const wrong = await page.getByText(/^No (subscriptions|Shorts|playlists)/).count();
		down = false;
		while (await retry.count()) {
			await retry.first().click();
			await T(400);
		}
		await page.locator(after).first().waitFor({ timeout: 15000 });
		check(`unreachable-${name}`, wrong === 0, { wrong });
	}
	down = true;
	await page.goto(`${base}/watch/vid00000002`);
	await page.getByRole('button', { name: 'Add to playlist' }).first().click();
	const again = page.getByRole('menuitem', { name: 'Retry' });
	await again.waitFor({ timeout: 15000 });
	await page.screenshot({ path: file('d1440', 'unreachable-save') });
	down = false;
	await again.click();
	await page.getByRole('menuitemcheckbox').first().waitFor({ timeout: 8000 });
	check('unreachable-save', (await again.count()) === 0);
});

// No English among the ages of an Italian page.
await scenario(
	'ages-in-italian',
	async (page) => {
		for (const path of ['/', '/watch/vid00000001']) {
			await page.goto(base + path);
			await waitPage(page, 2500);
			const text = await page.evaluate(() => document.body.innerText);
			const english = text.match(/[^\n]*\b(ago|views|watching)\b[^\n]*/g) ?? [];
			check('ages-in-italian', english.length === 0 && /\sfa\b/.test(text), {
				path,
				english: english.slice(0, 4)
			});
			await page.screenshot({ path: file('d1440', `italian${path.replaceAll('/', '-')}`) });
		}
	},
	{ locale: 'it-IT' }
);

await scenario(
	'list-retry',
	async (page) => {
		let down = true;
		await page.route(
			(url) => decodeURIComponent(url.href).includes('continuation=next'),
			(route) =>
				down && route.request().method() !== 'OPTIONS' ? route.fulfill(refused) : route.fallback()
		);
		await page.goto(`${base}/channel/UC_anna`);
		await waitPage(page, 1500);
		await toBottom(page);
		const retry = page.getByRole('alert').getByRole('button', { name: 'Retry' });
		await retry.waitFor({ timeout: 8000 });
		check('list-failed-offers-retry', true);
		await page.screenshot({ path: file('d1440', 'list-retry') });
		down = false;
		await retry.click();
		await page.getByText('two00000011').first().waitFor({ timeout: 8000 });
		await toBottom(page);
		await T(800);
		check('list-retry-goes-on', (await page.getByRole('alert').count()) === 0);
		await page.getByRole('tab', { name: 'Shorts' }).click();
		await waitPage(page, 1000);
		const cover = await page.evaluate(() => {
			const link = [...document.querySelectorAll('a')].find((a) =>
				a.textContent.includes('sho00000000')
			);
			const box = link?.querySelector('[class*="aspect"]')?.getBoundingClientRect();
			return box ? Math.round((box.height / box.width) * 100) / 100 : 0;
		});
		check('shorts-upright', cover === 1.78, { cover });
		await page.screenshot({ path: file('d1440', 'channel-shorts') });

		// A Short picked there opens the vertical pager, which goes on through the channel's list.
		const slide = () =>
			page.evaluate(() => {
				const at = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
				return at?.closest('.slide')?.getAttribute('aria-label') ?? '';
			});
		await page
			.getByRole('link', { name: /sho00000010/ })
			.first()
			.click();
		await waitPage(page, 1500);
		const picked = await slide();
		check('channel-short-opens-there', picked.includes('sho00000010'), { picked });
		await page.keyboard.press('ArrowDown');
		await T(1500);
		const after = await slide();
		check('channel-short-next', after.includes('sho00000011'), { after });
		await page.keyboard.press('ArrowDown');
		await T(1500);
		const paged = await slide();
		check('channel-short-next-page', paged.includes('shp00000000'), { paged });
		await page.screenshot({ path: file('d1440', 'channel-shorts-pager') });
		await page.keyboard.press('Escape');
		await waitPage(page, 1000);
		check(
			'channel-short-back',
			page.url().includes('/channel/UC_anna') &&
				(await page.locator('[data-testid=shorts-pager]').count()) === 0
		);
		check(
			'channel-back-as-left',
			(await page.getByRole('tab', { name: 'Shorts' }).getAttribute('aria-selected')) === 'true' &&
				(await page.getByRole('link', { name: /sho00000010/ }).count()) > 0
		);

		// The same channel opened again from the pager: Back finds each as it was left, a search too.
		const chosen = (name) => page.getByRole('tab', { name }).getAttribute('aria-selected');
		await page
			.getByRole('link', { name: /sho00000010/ })
			.first()
			.click();
		await waitPage(page, 1500);
		await page.locator('[data-testid=shorts-pager] a[href*="/channel/"]').first().click();
		await waitPage(page, 1500);
		const fresh = await chosen('Videos');
		await page.goBack();
		await waitPage(page, 1000);
		await page.goBack();
		await waitPage(page, 1000);
		check('channel-twice-first-as-left', fresh === 'true' && (await chosen('Shorts')) === 'true', {
			url: page.url()
		});

		// A search in the channel is still open after a video from it.
		await page.getByRole('tab', { name: 'Videos' }).click();
		await waitPage(page, 800);
		await page.locator('main').getByRole('button', { name: 'Search' }).last().click();
		await page.getByPlaceholder('Search').last().fill('hit');
		const hit = page.getByRole('link', { name: /hit00000001/ }).first();
		await hit.waitFor({ timeout: 8000 });
		await hit.click();
		await waitPage(page, 1000);
		await page.goBack();
		await waitPage(page, 1000);
		check(
			'channel-search-as-left',
			(await hit.count()) === 1 &&
				(await page.getByPlaceholder('Search').last().inputValue()) === 'hit'
		);
		await page.screenshot({ path: file('d1440', 'channel-search-back') });

		// A link to it (a reload) starts at the same Short and still goes on through the channel.
		await page.goto(`${base}/shorts?v=sho00000003&channel=UC_anna`);
		await waitPage(page, 1500);
		await page.keyboard.press('ArrowDown');
		await T(1500);
		const linked = await slide();
		check('channel-short-link-goes-on', /sho0000000/.test(linked) && !linked.includes('00003'), {
			linked
		});
	},
	{
		routes: {
			'channels/UC_anna': {
				...channel('UC_anna'),
				authorId: 'UC_anna',
				tabs: ['videos', 'shorts', 'playlists']
			},
			'channels/UC_anna/videos': (url) =>
				url.includes('continuation')
					? { videos: cards('two', 12) }
					: { videos: cards('one', 12), continuation: 'next' },
			'channels/UC_anna/search': cards('hit', 3),
			'channels/UC_anna/shorts': (url) =>
				url.includes('continuation')
					? { videos: cards('shp', 6) }
					: { videos: cards('sho', 12), continuation: 'next' }
		}
	}
);

// A link to a Short, shared to the app or pasted in the search, opens upright.
await scenario('short-link', async (page) => {
	await page.goto(
		`${base}/share?url=${encodeURIComponent('https://www.youtube.com/shorts/vid00000004')}`
	);
	await waitPage(page, 1500);
	const pager = page.locator('[data-testid=shorts-pager]');
	check(
		'short-link-shared',
		page.url().endsWith('/shorts?v=vid00000004') && (await pager.count()) === 1,
		{
			url: page.url()
		}
	);
	await page.goto(base);
	await waitPage(page, 1000);
	const search = page.getByPlaceholder('Search').first();
	await search.click();
	await page.keyboard.type('https://www.youtube.com/shorts/vid00000005');
	await page.keyboard.press('Enter');
	await waitPage(page, 1500);
	check(
		'short-link-pasted',
		page.url().endsWith('/shorts?v=vid00000005') && (await pager.count()) === 1,
		{
			url: page.url()
		}
	);
	await page.screenshot({ path: file('d1440', 'short-link') });
	// The whole picture pauses and resumes, not a strip of it.
	const paused = () => page.evaluate(() => document.querySelector('.slide video').paused);
	const before = await paused();
	await page.mouse.click(720, 600);
	await T(300);
	const stopped = await paused();
	await page.mouse.click(720, 200);
	await T(300);
	check('short-tap-anywhere', !before && stopped && !(await paused()), { before, stopped });
});

await scenario('delete-playlist', async (page) => {
	let deleted = 0;
	page.on('request', (request) => request.method() === 'DELETE' && deleted++);
	await page.goto(`${base}/playlists`);
	const menus = page.getByRole('button', { name: /^More:/ });
	await menus.first().waitFor();
	const named = await menus.evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')));
	check('watch-later-stays', named.length > 1 && !named.some((name) => /Watch later/.test(name)), {
		named
	});
	await menus.first().click();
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
	// The dialog has to be gone before the field can take the focus again.
	await page.getByRole('dialog').waitFor({ state: 'detached' });
	await T(600);
	await field.focus();
	await page.keyboard.type('cats', { delay: 150 });
	const typed = await page.getByRole('dialog').locator('input').inputValue();
	check('search-field-typing', typed === 'cats', { typed });
});

await scenario('escape-dialog', async (page) => {
	await page.goto(base);
	await page.locator('a[href*="/watch/vid00000001"]').first().click();
	await playing(page);
	await page.keyboard.press('?');
	await page.getByRole('dialog').waitFor();
	await page.getByRole('dialog').getByRole('button').first().focus();
	await page.keyboard.press('Escape');
	await page.getByRole('dialog').waitFor({ state: 'detached' });
	await T(800);
	check('escape-dialog', page.url().includes('/watch/vid00000001'), { url: page.url() });
	await page.keyboard.press('Escape');
	await page.locator('[data-slot="miniplayer"]').waitFor();
	check('escape-leaves-video', true);
});

await scenario('timed-link-back', async (page) => {
	await page.goto(`${base}/subscriptions`);
	await waitPage(page, 1000);
	await page.goto(`${base}/watch/vid00000001?time=2`);
	await playing(page);
	const moved = await page.evaluate(() => {
		const video = document.querySelector('video');
		video.currentTime = video.duration / 2;
		return video.duration / 2;
	});
	await T(1000);
	await page.locator('a[href$="/subscriptions"]').first().click();
	await page.locator('[data-slot="miniplayer"]').waitFor();
	await page.goBack();
	await page.waitForURL(/time=2/);
	await T(1500);
	const at = await page.evaluate(() => document.querySelector('video').currentTime);
	check('timed-link-back', at >= moved, { at, moved });
});

await scenario(
	'hide-shorts-channel',
	async (page) => {
		await page.goto(`${base}/channel/UC_anna`);
		await page.getByRole('tab', { name: 'Videos' }).waitFor();
		check('hide-shorts-channel', (await page.getByRole('tab', { name: 'Shorts' }).count()) === 0);
	},
	{ entries: { hideShorts: serialize(true) } }
);

await scenario('mini-other-video', async (page) => {
	await page.goto(`${base}/watch/vid00000001?playlist=PLmock1`);
	await playing(page);
	await T(3000);
	await page.locator('a[href$="/subscriptions"]').first().click();
	await page.locator('[data-slot="miniplayer"]').waitFor();
	await page.getByRole('tab', { name: 'Videos' }).click();
	const card = page
		.locator('a[href*="/watch/"]:not([href*="vid00000001"]):not([href*="vid00000002"])')
		.first();
	await card.waitFor();
	const picked = (await card.getAttribute('href')).match(/watch\/([^?]+)/)[1];
	// The playlist's next video answers late, and the one picked meanwhile later still.
	const asked = [];
	for (const [id, ms] of [
		['vid00000002', 3000],
		[picked, 7000]
	])
		await page.route(
			(url) => decodeURIComponent(url.href).includes(`api/v1/videos/${id}`),
			async (route) => {
				asked.push(id);
				await T(ms);
				await route.fallback();
			}
		);
	await page.keyboard.press('Shift+N');
	await T(500);
	await card.click();
	await T(12000);
	check('mini-other-video', page.url().includes(picked) && asked.includes('vid00000002'), {
		url: page.url(),
		asked
	});
});

await scenario('sleep-countdown', async (page) => {
	await page.clock.install();
	await page.goto(`${base}/watch/vid00000001`);
	await playing(page);
	await page.getByRole('button', { name: 'Sleep timer' }).first().click();
	const preset = page.getByRole('dialog').locator('.grid button').first();
	const minutes = parseInt(await preset.innerText(), 10);
	await preset.click();
	await page.clock.fastForward(minutes * 60_000 - 3000);
	await toEnd(page);
	await page.locator('.autoplay-countdown').waitFor({ timeout: 2500 });
	await T(8000);
	const held = async () =>
		page.url().includes('vid00000001') && (await page.locator('.autoplay-countdown').count()) === 0;
	check('sleep-countdown', await held(), { url: page.url() });
	// The viewer is back: a video they pick plays.
	await page.locator('a[href*="/watch/"]').first().click();
	await page.waitForURL((url) => !url.href.includes('vid00000001'), { timeout: 10000 });
	await playing(page);
	check('sleep-then-play', true);
});

await scenario('sleep-next-key', async (page) => {
	await page.addInitScript(() => {
		const set = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession);
		window.__media = {};
		navigator.mediaSession.setActionHandler = (action, handler) => {
			window.__media[action] = handler;
			set(action, handler);
		};
	});
	await page.clock.install();
	await page.goto(`${base}/watch/vid00000001`);
	await playing(page);
	await page.getByRole('button', { name: 'Sleep timer' }).first().click();
	const preset = page.getByRole('dialog').locator('.grid button').first();
	const minutes = parseInt(await preset.innerText(), 10);
	await preset.click();
	await page.clock.fastForward(minutes * 60_000 + 1000);
	await page.waitForFunction(() => document.querySelector('video').paused);
	// A lock screen or headset key: nothing reaches the page but the media session's call.
	await page.evaluate(() => window.__media.nexttrack({ action: 'nexttrack' }));
	await page.waitForURL((url) => !url.href.includes('vid00000001'), { timeout: 10000 });
	await playing(page);
	check('sleep-next-key', true);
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

const pinned = await makePinRecord('4821', 10);
const session = (username) =>
	serialize({ username, token: `tok-${username}`, instance: 'http://mock.invidious' });

/** Storage written once: what the app then deletes stays deleted across its reloads. */
const seed = (page, entries) =>
	page.addInitScript((data) => {
		if (!sessionStorage.getItem('seeded')) {
			sessionStorage.setItem('seeded', '1');
			sessionStorage.setItem('newUiChosen', 'true');
			for (const [key, value] of Object.entries(data)) localStorage.setItem(key, value);
		} else if (localStorage.getItem('authToken')?.includes('mock-token')) {
			// The harness's own default sign-in, put back on every load.
			localStorage.removeItem('authToken');
		}
	}, entries);
const stored = (page, key) => page.evaluate((name) => localStorage.getItem(name), key);
const unlockAnna = async (page) => {
	await page.getByRole('dialog').getByRole('button', { name: 'Anna' }).click({ timeout: 20000 });
	const pin = page.getByRole('dialog').filter({ hasText: 'PIN for Anna' });
	await pin.waitFor();
	await page.keyboard.type('4821', { delay: 100 });
};

await scenario('sign-out-to-locked', async (page) => {
	await seed(page, {
		activeProfile: serialize('2'),
		authToken: session('Bea'),
		'1:authToken': session('Anna'),
		'3:authToken': session('Carl'),
		profiles: serialize([profile('1', 'Anna'), profile('2', 'Bea'), profile('3', 'Carl')]),
		profilePins: serialize({ 3: pinned })
	});
	await page.goto(`${base}/`);
	await waitPage(page, 2000);
	await page
		.locator('[data-slot="sidebar-inset"] > div')
		.first()
		.locator('[data-slot="dropdown-menu-trigger"]')
		.last()
		.click();
	await page.getByRole('menuitem', { name: 'Sign out Bea' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Carl' }).waitFor({ timeout: 20000 });
	await page.getByRole('dialog').getByRole('button', { name: 'Anna' }).click();
	await waitPage(page, 3000);
	check('sign-out-to-locked', (await stored(page, 'authToken')) === session('Anna'), {
		active: await stored(page, 'activeProfile')
	});
});

await scenario('remove-to-locked', async (page) => {
	await seed(page, {
		materialiousBackendUrl: serialize('http://mock.backend'),
		rawMasterKey: serialize('bW9jay1tYXN0ZXIta2V5'),
		materialiousAuthToken: serialize('mock-session'),
		activeProfile: serialize('2'),
		authToken: session('Bea'),
		'1:authToken': session('Anna'),
		profiles: serialize([profile('1', 'Anna'), profile('2', 'Bea')]),
		profilePins: serialize({ 1: pinned })
	});
	await page.goto(`${base}/`);
	await waitPage(page, 2500);
	await page.evaluate(() => {
		const link = document.createElement('a');
		link.href = '/settings?section=account';
		document.body.append(link);
		link.click();
	});
	await page.getByRole('button', { name: 'Remove Bea' }).click({ timeout: 20000 });
	await page.getByRole('alertdialog').getByRole('button', { name: 'Remove Bea' }).click();
	await unlockAnna(page);
	await waitPage(page, 3000);
	check('remove-to-locked', (await stored(page, 'authToken')) === session('Anna'), {
		active: await stored(page, 'activeProfile')
	});
});

// Profile #1 signed out: choosing it saves the account in use before the sign-in page, so
// signing in there cannot overwrite it.
await scenario('sign-in-again', async (page) => {
	await seed(page, {
		materialiousBackendUrl: serialize('http://mock.backend'),
		rawMasterKey: serialize('bW9jay1tYXN0ZXIta2V5'),
		materialiousAuthToken: serialize('mock-session'),
		activeProfile: serialize('2'),
		authToken: session('Bea'),
		profiles: serialize([profile('1', 'Anna'), profile('2', 'Bea')])
	});
	await page.goto(`${base}/`);
	await waitPage(page, 2500);
	await page
		.locator('[data-slot="sidebar-inset"] > div')
		.first()
		.locator('[data-slot="dropdown-menu-trigger"]')
		.last()
		.click();
	await page.getByRole('menuitem', { name: /Anna/ }).click();
	await page.waitForURL(/login\/internal/, { timeout: 20000 });
	await waitPage(page, 2000);
	const now = {
		active: await stored(page, 'activeProfile'),
		live: await stored(page, 'authToken'),
		saved: await stored(page, '2:authToken')
	};
	check(
		'sign-in-again',
		now.active === serialize('1') &&
			[null, serialize(null)].includes(now.live) &&
			now.saved === session('Bea'),
		now
	);
});

// Saved profiles keep their own settings, search history and learned taste, across real reloads.
const two = (more = {}) => ({
	profiles: serialize([profile('1', 'Anna'), profile('2', 'Bea')]),
	authToken: session('Anna'),
	'2:authToken': session('Bea'),
	...more
});
const json = async (page, key) => {
	const raw = await stored(page, key);
	return raw === null ? null : deserialize(raw);
};
const shorts = (page) => page.locator('[data-slot="sidebar"] a[href$="/shorts"]').count();
const profileMenu = (page) =>
	page
		.locator('[data-slot="sidebar-inset"] > div')
		.first()
		.locator('[data-slot="dropdown-menu-trigger"]')
		.last()
		.click();
const switchTo = async (page, label) => {
	await profileMenu(page);
	await Promise.all([
		page.waitForEvent('load', { timeout: 20000 }),
		page.getByRole('menuitem', { name: new RegExp(label) }).click({ timeout: 15000 })
	]);
	await waitPage(page, 2000);
};
const search = async (page, query) => {
	await page.keyboard.press('/');
	await page.getByRole('dialog').locator('input').fill(query);
	await page.keyboard.press('Enter');
	await page.waitForURL(/\/search\//);
	await waitPage(page, 800);
};
const pastSearches = async (page) => {
	await page.keyboard.press('/');
	await page.getByRole('dialog').waitFor();
	await T(500);
	const text = await page.getByRole('dialog').innerText();
	await page.keyboard.press('Escape');
	await T(500);
	return ['risotto', 'pesto'].filter((word) => text.includes(word));
};

await scenario('profiles-apart', async (page) => {
	await seed(
		page,
		two({
			profileNamespaces: serialize(true),
			searchHistoryEnabled: serialize(true),
			'2:searchHistoryEnabled': serialize(true),
			'2:hideShorts': serialize(true)
		})
	);
	await page.goto(`${base}/`);
	await waitPage(page, 2500);
	const seen = { annaShorts: await shorts(page) };
	await search(page, 'risotto');
	await switchTo(page, 'Bea');
	seen.beaShorts = await shorts(page);
	seen.beaBefore = await pastSearches(page);
	await search(page, 'pesto');
	await switchTo(page, 'Anna');
	seen.annaShortsBack = await shorts(page);
	seen.anna = await pastSearches(page);
	await switchTo(page, 'Bea');
	seen.bea = await pastSearches(page);
	seen.stored = [await json(page, '1:searchHistory'), await json(page, '2:searchHistory')];
	check(
		'profiles-apart',
		JSON.stringify(seen) ===
			JSON.stringify({
				annaShorts: 1,
				beaShorts: 0,
				beaBefore: [],
				annaShortsBack: 1,
				anna: ['risotto'],
				bea: ['pesto'],
				stored: [['risotto'], ['pesto']]
			}),
		seen
	);
});

// Installs made before: everything sits under the unprefixed keys.
const before = {
	hideShorts: serialize(true),
	searchHistoryEnabled: serialize(true),
	searchHistory: serialize(['risotto']),
	feedSeen: serialize({ vid00000001: [1, 1] })
};
for (const [name, entries, expected] of [
	[
		'update-one-profile',
		{ profiles: serialize([profile('1', 'Anna')]), authToken: session('Anna'), ...before },
		{ past: ['risotto'], own: null }
	],
	[
		'update-one-not-first',
		{
			profiles: serialize([profile('2', 'Bea')]),
			activeProfile: serialize('2'),
			authToken: session('Bea'),
			...before
		},
		{ past: ['risotto'], own: ['risotto'] }
	],
	[
		'update-two',
		{
			...two(before),
			activeProfile: serialize('2'),
			authToken: session('Bea'),
			'2:authToken': null
		},
		{ past: [], own: [] }
	]
]) {
	await scenario(name, async (page) => {
		await seed(
			page,
			Object.fromEntries(Object.entries(entries).filter(([, value]) => value !== null))
		);
		await page.goto(`${base}/`);
		await waitPage(page, 2500);
		await page.reload();
		await waitPage(page, 2500);
		const got = {
			hidden: (await shorts(page)) === 0,
			past: await pastSearches(page),
			own: await json(page, '2:searchHistory'),
			signedIn: (await json(page, 'authToken'))?.username,
			marked: await json(page, 'profileNamespaces')
		};
		const wanted = {
			hidden: true,
			...expected,
			signedIn: name === 'update-one-profile' ? 'Anna' : 'Bea',
			marked: true
		};
		check(name, JSON.stringify(got) === JSON.stringify(wanted), got);
	});
}

await scenario('home-with-default-page', async (page) => {
	await seed(page, { defaultPage: serialize('/history') });
	await page.goto(`${base}/`);
	await page.waitForURL(/\/history/, { timeout: 20000 });
	await waitPage(page, 1500);
	await page.locator('[data-slot="sidebar"] a[href="/"]').first().click();
	await T(2000);
	check('home-with-default-page', new URL(page.url()).pathname === '/', { url: page.url() });
});

// "Add account" with a password: the added account starts from the defaults with no link of the
// other's, and adding one already saved leaves nothing under the reserved id.
await sodium.ready;
const salt = new Uint8Array(16);
const master = new Uint8Array(32).fill(7);
const nonce = new Uint8Array(24);
const key = sodium.crypto_pwhash(
	sodium.crypto_secretbox_KEYBYTES,
	'secret-password',
	salt,
	sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE,
	sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE,
	sodium.crypto_pwhash_ALG_DEFAULT
);
const b64 = (bytes) => sodium.to_base64(bytes);
const account = (id, username) => ({
	id,
	kind: 'materialious',
	label: username,
	username,
	backendUrl: 'http://mock.backend',
	addedAt: Number(id)
});
/** The server's side of a password sign-in: Anna's session until `username` signs in. */
async function mockSignIn(page, username) {
	let signedIn = 'Anna';
	const reply = (route, body) =>
		route.fulfill({
			status: 200,
			contentType: 'application/json',
			headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
			body: JSON.stringify(body)
		});
	await page.route(
		(url) =>
			/mock\.backend\/api\/user\/(login|me|[^/]+\/public)(\?|$)/.test(decodeURIComponent(url.href)),
		(route) => {
			if (route.request().method() === 'OPTIONS') return route.fallback();
			// The proxy adds a query of its own.
			const url = decodeURIComponent(route.request().url()).replace(/\?.*/, '');
			if (url.endsWith('/me')) return reply(route, { id: signedIn, username: signedIn });
			if (url.endsWith('/public'))
				return reply(route, { passwordSalt: b64(salt), decryptionKeySalt: b64(salt) });
			signedIn = username;
			return reply(route, {
				token: `session-${username}`,
				masterKeyNonce: b64(nonce),
				masterKeyCipher: b64(sodium.crypto_secretbox_easy(master, nonce, key))
			});
		}
	);
}
const fillSignIn = async (page, username) => {
	await page.waitForURL(/login\/internal/, { timeout: 20000 });
	await waitPage(page, 2000);
	// The card opens on this device's code: the password is its other tab.
	const tab = page.getByRole('tab', { name: 'Password' });
	if (await tab.count()) await tab.click();
	await page.locator('#username').fill(username);
	await page.locator('#password').fill('secret-password');
	await page.locator('#password').press('Enter');
};
const anna = (more = {}) => ({
	profileNamespaces: serialize(true),
	materialiousBackendUrl: serialize('http://mock.backend'),
	rawMasterKey: serialize(b64(master)),
	materialiousAuthToken: serialize('session-Anna'),
	authToken: session('Anna'),
	profiles: serialize([account('1', 'Anna')]),
	...more
});
const addAccount = async (page) => {
	await profileMenu(page);
	await page.getByRole('menuitem', { name: /Add/ }).click();
	await page.waitForURL(/login\/internal/, { timeout: 20000 });
	await waitPage(page, 2000);
};

// Profile #1 signed out, another account signs in there: nothing of the first one's is left.
for (const [name, username, expected] of [
	['sign-out-then-another', 'Bea', []],
	['sign-out-then-same', 'Anna', ['risotto']]
]) {
	await scenario(name, async (page) => {
		await mockSignIn(page, username);
		await seed(
			page,
			anna({
				searchHistoryEnabled: serialize(true),
				'1:searchHistory': serialize(['risotto'])
			})
		);
		await page.goto(`${base}/`);
		await waitPage(page, 2500);
		await profileMenu(page);
		await page.getByRole('menuitem', { name: 'Sign out Anna' }).click();
		await fillSignIn(page, username);
		await page.waitForURL((url) => !url.pathname.includes('/login/'), { timeout: 30000 });
		await waitPage(page, 3000);
		const got = {
			past: await pastSearches(page),
			stored: (await json(page, '1:searchHistory')) ?? []
		};
		check(name, JSON.stringify(got) === JSON.stringify({ past: expected, stored: expected }), got);
	});
}

// "Add account" cancelled, or left with no word: the account in use keeps syncing its settings.
for (const [name, leave] of [
	[
		'add-cancelled',
		async (page) => {
			const loaded = page.waitForEvent('load', { timeout: 20000 });
			await page.getByRole('button', { name: 'Cancel' }).last().click();
			await loaded;
		}
	],
	['add-left-by-back', (page) => page.goBack()],
	['add-left-by-address', (page) => page.goto(`${base}/history`)]
]) {
	await scenario(name, async (page) => {
		const reads = [];
		await seed(page, anna());
		await page.goto(`${base}/`);
		await waitPage(page, 2500);
		await addAccount(page);
		page.on('request', (request) => {
			if (decodeURIComponent(request.url()).includes('keyValue/themeColor')) reads.push(1);
		});
		await leave(page);
		await waitPage(page, 3000);
		const got = {
			pending: await stored(page, 'pendingProfile'),
			synced: reads.length > 0,
			copy: await stored(page, '1:materialiousAuthToken'),
			signedIn: (await json(page, 'authToken'))?.username
		};
		check(
			name,
			JSON.stringify(got) ===
				JSON.stringify({ pending: null, synced: true, copy: null, signedIn: 'Anna' }),
			got
		);
	});
}

// The sign-in page left by a link of the app: no new page is loaded by the link itself.
await scenario('add-left-in-app', async (page) => {
	const reads = [];
	await seed(page, anna());
	await page.goto(`${base}/`);
	await waitPage(page, 2500);
	await addAccount(page);
	page.on('request', (request) => {
		if (decodeURIComponent(request.url()).includes('keyValue/themeColor')) reads.push(1);
	});
	await page.locator('a[href$="/subscriptions"]').first().click();
	await waitPage(page, 3000);
	const got = {
		pending: await stored(page, 'pendingProfile'),
		synced: reads.length > 0,
		copy: await stored(page, '1:materialiousAuthToken'),
		path: new URL(page.url()).pathname
	};
	check(
		'add-left-in-app',
		JSON.stringify(got) ===
			JSON.stringify({ pending: null, synced: true, copy: null, path: '/subscriptions' }),
		got
	);
});

// With no Materialious server the sign-in to add is the Invidious one: it stays in progress.
await scenario('add-account-invidious', async (page) => {
	await seed(page, {
		authToken: session('Anna'),
		profiles: serialize([profile('1', 'Anna')])
	});
	await page.goto(`${base}/`);
	await waitPage(page, 2500);
	await profileMenu(page);
	await page.getByRole('menuitem', { name: /Add/ }).click();
	await page.waitForURL(/login\/invidious/, { timeout: 20000 });
	await waitPage(page, 2000);
	const got = {
		pending: !!(await stored(page, 'pendingProfile')),
		path: new URL(page.url()).pathname
	};
	check('add-account-invidious', got.pending && got.path === '/login/invidious', got);
});

// An install made before, with no room left: it starts, and what was learned is moved.
await scenario('update-storage-full', async (page) => {
	await seed(page, {
		profiles: serialize([profile('1', 'Anna')]),
		authToken: session('Anna'),
		...before,
		searchHistory: serialize(['risotto', 'x'.repeat(100_000)])
	});
	// Runs after the seeding, on the first load only.
	await page.addInitScript(() => {
		if (sessionStorage.getItem('filled')) return;
		sessionStorage.setItem('filled', '1');
		for (let size = 1 << 22, n = 0; size >= 1;) {
			try {
				localStorage.setItem(`filler${n++}`, 'x'.repeat(size));
			} catch {
				size >>= 1;
			}
		}
	});
	await page.goto(`${base}/`);
	await waitPage(page, 4000);
	const got = {
		started: (await page.locator('[data-slot="sidebar"] a[href="/"]').count()) > 0,
		moved: (await stored(page, '1:searchHistory'))?.length > 100_000,
		past: await pastSearches(page)
	};
	check('update-storage-full', got.started && got.moved && got.past.includes('risotto'), got);
});

// The app opened in a second tab while the first is signing the new account in.
await scenario('add-with-second-tab', async (page) => {
	await mockSignIn(page, 'Carl');
	await seed(page, anna());
	await page.goto(`${base}/`);
	await waitPage(page, 2500);
	await addAccount(page);
	const other = await page.context().newPage();
	await other.goto(`${base}/`);
	await T(4000);
	await other.close();
	await fillSignIn(page, 'Carl');
	await page.waitForURL((url) => !url.pathname.includes('/login/'), { timeout: 30000 });
	await waitPage(page, 3000);
	const got = (await json(page, 'profiles')).map((p) => p.username);
	check('add-with-second-tab', JSON.stringify(got) === JSON.stringify(['Anna', 'Carl']), { got });
});

for (const [name, username] of [
	['add-account', 'Carl'],
	['add-account-again', 'Anna']
]) {
	await scenario(name, async (page) => {
		await mockSignIn(page, username);
		await seed(page, {
			profileNamespaces: serialize(true),
			materialiousBackendUrl: serialize('http://mock.backend'),
			rawMasterKey: serialize(b64(master)),
			materialiousAuthToken: serialize('session-Anna'),
			authToken: session('Anna'),
			hideShorts: serialize(true),
			profiles: serialize([account('1', 'Anna')])
		});
		await page.goto(`${base}/`);
		await waitPage(page, 2500);
		await profileMenu(page);
		await page.getByRole('menuitem', { name: /Add/ }).click();
		await page.waitForURL(/login\/internal/, { timeout: 20000 });
		await waitPage(page, 2000);
		const loaded = page.waitForEvent('load', { timeout: 30000 }).catch(() => null);
		await fillSignIn(page, username);
		if (username !== 'Anna') await loaded;
		await page.waitForURL((url) => !url.pathname.includes('/login/'), { timeout: 30000 });
		await waitPage(page, 3000);
		const got = await page.evaluate(() => ({
			keys: Object.keys(localStorage),
			values: { ...localStorage }
		}));
		const value = (k) => (k in got.values ? deserialize(got.values[k]) : null);
		const active = value('activeProfile') ?? '1';
		const state = {
			active: active === '1' ? '1' : 'new',
			link: value('authToken')?.username ?? null,
			shortsShown: (await shorts(page)) === 1,
			annaKeeps: value('hideShorts'),
			profiles: value('profiles').map((p) => p.username),
			strays: got.keys.filter(
				(k) =>
					k.includes(':') &&
					!k.startsWith('1:') &&
					!value('profiles').some((p) => k.startsWith(`${p.id}:`))
			)
		};
		const wanted =
			username === 'Anna'
				? { active: '1', shortsShown: false, profiles: ['Anna'] }
				: { active: 'new', link: null, shortsShown: true, profiles: ['Anna', 'Carl'] };
		check(
			name,
			Object.entries(wanted).every(([k, v]) => JSON.stringify(state[k]) === JSON.stringify(v)) &&
				state.annaKeeps === true &&
				state.strays.length === 0,
			state
		);
	});
}

await browser.close();
process.exitCode = failures ? 1 : 0;
